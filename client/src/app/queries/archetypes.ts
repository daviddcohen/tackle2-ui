import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AxiosError } from "axios";
import { objectify } from "radash";

import { DEFAULT_REFETCH_INTERVAL } from "@app/Constants";
import { Archetype } from "@app/api/models";
import {
  createArchetype,
  deleteArchetype,
  getArchetypeById,
  getArchetypes,
  updateArchetype,
} from "@app/api/rest";

import { assessmentsByItemIdQueryKey } from "./assessments";
import { pollUntilFirstLoadFails } from "./polling";
import { useRetryUnlessNotFound } from "./retry";

export const ARCHETYPES_QUERY_KEY = "archetypes";
export const ARCHETYPE_QUERY_KEY = "archetype";

export const useFetchArchetypes = (
  refetchInterval: number | false = DEFAULT_REFETCH_INTERVAL,
  enabled: boolean = true
) => {
  const queryClient = useQueryClient();
  const { data, isLoading, isSuccess, error, failureCount, refetch } = useQuery(
    {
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
    }
  );

  const archetypesById = useMemo(() => {
    return !data ? {} : objectify(data, ({ id }) => id);
  }, [data]);

  return {
    archetypes: data || [],
    archetypesById,
    isFetching: isLoading,
    /** No data yet; stays true through the retries of a first load. */
    isLoading,
    /** Failed attempts of the current fetch, so a caller can stop waiting after the first. */
    failureCount,
    isSuccess,
    error,
    refetch,
  };
};

export const useFetchArchetypeById = (
  id?: number | string,
  refetchInterval: number | false = DEFAULT_REFETCH_INTERVAL
) => {
  const retry = useRetryUnlessNotFound();
  const { data, isLoading, error } = useQuery({
    queryKey: [ARCHETYPE_QUERY_KEY, String(id)],
    queryFn: () =>
      id === undefined ? Promise.resolve(undefined) : getArchetypeById(id),
    onError: (error: AxiosError) => console.log("error, ", error),
    enabled: id !== undefined,
    refetchInterval: (data, query) =>
      pollUntilFirstLoadFails(data, query, refetchInterval),
    // A missing archetype is said right away (no retries on 404).
    retry,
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

export const useUpdateArchetypeMutation = (
  onSuccess: (updatedArchetype: Archetype) => void,
  onError: (err: AxiosError) => void
) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: updateArchetype,
    onSuccess: (_, updatedArchetype) => {
      queryClient.invalidateQueries({ queryKey: [ARCHETYPES_QUERY_KEY] });
      queryClient.invalidateQueries({
        queryKey: [ARCHETYPE_QUERY_KEY, String(updatedArchetype.id)],
      });
      onSuccess(updatedArchetype);
    },
    onError: onError,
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
      onSuccess(archetype);
    },
    onError: onError,
  });
};
