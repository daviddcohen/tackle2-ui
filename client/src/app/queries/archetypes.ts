import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AxiosError } from "axios";
import { objectify } from "radash";

import { DEFAULT_REFETCH_INTERVAL } from "@app/Constants";
import { Archetype, TargetProfile } from "@app/api/models";
import {
  createArchetype,
  deleteArchetype,
  getArchetypeById,
  getArchetypes,
  updateArchetype,
} from "@app/api/rest";

import { invalidateAgentic } from "./agentic/keys";
import { assessmentsByItemIdQueryKey } from "./assessments";
import { useFirstLoadState } from "./polling";
import { pollUnlessNotFound, useRetryUnlessNotFound } from "./retry";

export const ARCHETYPES_QUERY_KEY = "archetypes";
export const ARCHETYPE_QUERY_KEY = "archetype";

export const useFetchArchetypes = (
  refetchInterval: number | false = DEFAULT_REFETCH_INTERVAL,
  enabled: boolean = true
) => {
  const queryClient = useQueryClient();
  const {
    data,
    isInitialLoading,
    isSuccess,
    isRefetchError,
    failureCount,
    refetch,
    isLoading: isQueryLoading,
    error: queryError,
    errorUpdatedAt,
  } = useQuery({
    queryKey: [ARCHETYPES_QUERY_KEY],
    queryFn: getArchetypes,
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: [assessmentsByItemIdQueryKey],
      });
    },
    onError: (error: AxiosError) => console.log(error),
    refetchInterval,
    enabled,
  });
  const { isLoading, error } = useFirstLoadState({
    isLoading: isQueryLoading,
    error: queryError,
    errorUpdatedAt,
  });

  const archetypesById = useMemo(() => {
    return !data ? {} : objectify(data, ({ id }) => id);
  }, [data]);

  return {
    archetypes: data || [],
    archetypesById,
    isFetching: isLoading,
    /** False while the query is disabled. */
    isInitialLoading,
    failureCount,
    isSuccess,
    error,
    /** The last refresh failed, but the list read before is still there. */
    isRefetchError,
    refetch,
  };
};

export const useFetchArchetypeById = (
  id?: number | string,
  refetchInterval: number | false = DEFAULT_REFETCH_INTERVAL
) => {
  const retry = useRetryUnlessNotFound();
  const {
    data,
    isLoading: isQueryLoading,
    error: queryError,
    errorUpdatedAt,
  } = useQuery({
    queryKey: [ARCHETYPE_QUERY_KEY, String(id)],
    queryFn: () =>
      id === undefined ? Promise.resolve(undefined) : getArchetypeById(id),
    onError: (error: AxiosError) => console.log("error, ", error),
    enabled: id !== undefined,
    refetchInterval: (_data, query) =>
      pollUnlessNotFound(query, refetchInterval),
    retry,
  });
  const { isLoading, error } = useFirstLoadState({
    isLoading: isQueryLoading,
    error: queryError,
    errorUpdatedAt,
  });

  return {
    archetype: data,
    isFetching: isLoading,
    fetchError: error,
  };
};

export const useCreateArchetypeMutation = (
  onSuccess: (archetype: Archetype) => void,
  onError: (err: AxiosError) => void
) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: createArchetype,
    onSuccess: (archetype) => {
      queryClient.invalidateQueries({ queryKey: [ARCHETYPES_QUERY_KEY] });
      onSuccess(archetype);
    },
    onError: onError,
  });
};

const lastSaves = new Map<number, Promise<unknown>>();

/**
 * Runs an archetype's saves one at a time. The Hub deletes a target profile
 * that a PUT leaves out, so a save has to read the profiles after the save
 * before it.
 */
const inTurn = <T>(archetypeId: number, save: () => Promise<T>) => {
  const turn = Promise.resolve(lastSaves.get(archetypeId)).then(save, save);
  lastSaves.set(archetypeId, turn);
  return turn;
};

/**
 * The form does not edit the target profiles and may hold old ones, so they are
 * read again before the PUT.
 */
export const useUpdateArchetypeMutation = (
  onSuccess: (updatedArchetype: Archetype) => void,
  onError: (err: AxiosError) => void
) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (archetype: Archetype) =>
      inTurn(archetype.id, async () => {
        const { profiles } = await getArchetypeById(archetype.id);
        await updateArchetype({ ...archetype, profiles });
      }),
    onSuccess: (_, updatedArchetype) => {
      queryClient.invalidateQueries({ queryKey: [ARCHETYPES_QUERY_KEY] });
      queryClient.invalidateQueries({
        queryKey: [ARCHETYPE_QUERY_KEY, String(updatedArchetype.id)],
      });
      // Plans, migrations and skills show the archetype's name.
      void invalidateAgentic(queryClient);
      onSuccess(updatedArchetype);
    },
    onError: onError,
  });
};

interface TargetProfilesWrite {
  archetype: Archetype;
  /**
   * Changes the profiles that the Hub has now. Undefined means there is nothing
   * left to save.
   */
  change: (profiles: TargetProfile[]) => TargetProfile[] | undefined;
  /** Plans and migrations show what is changed. */
  affectsPlans: boolean;
  isCreate?: boolean;
  /** The profile to delete. Its row is removed before the Hub answers. */
  deleted?: TargetProfile;
}

/**
 * Creates, changes or deletes target profiles of an archetype. The mutation's
 * result is false when there was nothing left to save.
 */
export const useWriteTargetProfilesMutation = (
  onSuccess: (write: TargetProfilesWrite) => void,
  onError: (err: AxiosError) => void
) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (write: TargetProfilesWrite) => {
      const { archetype, change, affectsPlans, isCreate, deleted } = write;
      const queryKey = [ARCHETYPE_QUERY_KEY, String(archetype.id)];
      const save = async () => {
        const latest = await getArchetypeById(archetype.id);
        const profiles = change(latest.profiles ?? []);
        if (!profiles) {
          queryClient.setQueryData(queryKey, latest);
          return false;
        }
        const updated = { ...latest, profiles };
        await updateArchetype(updated);
        // A read that started before this write would bring the old profiles
        // back.
        void queryClient.cancelQueries({ queryKey });
        // A new profile gets its id from the Hub, so the archetype is read
        // again below.
        if (!isCreate) queryClient.setQueryData(queryKey, updated);
        queryClient.invalidateQueries({ queryKey: [ARCHETYPES_QUERY_KEY] });
        queryClient.invalidateQueries({
          queryKey,
          refetchType: isCreate ? "none" : "active",
        });
        if (affectsPlans) void invalidateAgentic(queryClient);
        if (isCreate) await queryClient.refetchQueries({ queryKey });
        return true;
      };
      const remove = async () => {
        const shown =
          queryClient.getQueryData<Archetype>(queryKey) ?? archetype;
        void queryClient.cancelQueries({ queryKey });
        queryClient.setQueryData(queryKey, {
          ...shown,
          profiles: change(shown.profiles ?? []) ?? shown.profiles,
        });
        try {
          return await save();
        } catch (error) {
          // Put the row back here, because the read that follows may fail too.
          queryClient.setQueryData(queryKey, shown);
          queryClient.invalidateQueries({ queryKey });
          throw error;
        }
      };
      return inTurn(archetype.id, deleted ? remove : save);
    },
    onSuccess: (_, write) => onSuccess(write),
    onError,
  });
};

export const useDeleteArchetypeMutation = (
  onSuccess: (archetype: Archetype) => void,
  onError: (err: AxiosError) => void
) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (archetype: Archetype) => deleteArchetype(archetype.id),
    onSuccess: (_, archetype) => {
      queryClient.invalidateQueries({ queryKey: [ARCHETYPES_QUERY_KEY] });
      queryClient.invalidateQueries({
        queryKey: [ARCHETYPE_QUERY_KEY, String(archetype.id)],
      });
      // Plans, migrations and skills no longer show its target profiles.
      void invalidateAgentic(queryClient);
      onSuccess(archetype);
    },
    onError: onError,
  });
};
