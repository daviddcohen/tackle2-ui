import { useMemo } from "react";
import {
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { AxiosError } from "axios";

import { DEFAULT_REFETCH_INTERVAL } from "@app/Constants";
import {
  Assessment,
  AssessmentWithSectionOrder,
  InitialAssessment,
} from "@app/api/models";
import {
  createAssessment,
  deleteAssessment,
  getArchetypeById,
  getAssessmentById,
  getAssessments,
  getAssessmentsByItemId,
  updateAssessment,
} from "@app/api/rest";

import { ApplicationQueryKey, ApplicationsQueryKey } from "./applications";
import { ARCHETYPES_QUERY_KEY, ARCHETYPE_QUERY_KEY } from "./archetypes";
import { QuestionnairesQueryKey } from "./questionnaires";

export const assessmentsQueryKey = "assessments";
const assessmentQueryKey = "assessment";
export const assessmentsByItemIdQueryKey = "assessmentsByItemId";

export const useFetchAssessments = (
  refetchInterval: number | false = DEFAULT_REFETCH_INTERVAL
) => {
  const { isLoading, data, error } = useQuery({
    queryKey: [assessmentsQueryKey],
    queryFn: getAssessments,
    onError: (error: AxiosError) => console.log("error, ", error),
    refetchInterval,
  });

  const assessmentsWithOrder: AssessmentWithSectionOrder[] = useMemo(
    () => data?.map(addSectionOrderToQuestions) || [],
    [data]
  );

  return {
    assessments: assessmentsWithOrder || [],
    isFetching: isLoading,
    fetchError: error,
  };
};

export const useCreateAssessmentMutation = (
  isArchetype: boolean,
  onSuccess: (name: string) => void,
  onError: (err: AxiosError) => void
) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (assessment: InitialAssessment) =>
      createAssessment(assessment, isArchetype),
    onSuccess: (res) => {
      const isArchetype = !!res?.archetype?.id;
      queryClient.invalidateQueries({
        queryKey: [
          assessmentsByItemIdQueryKey,
          res?.application?.id,
          isArchetype,
        ],
      });
      queryClient.invalidateQueries({
        queryKey: [
          assessmentsByItemIdQueryKey,
          res?.archetype?.id,
          isArchetype,
        ],
      });
      onSuccess(res.name);
    },
    onError: onError,
  });
};

export const useUpdateAssessmentMutation = (
  onSuccess?: (name: string) => void,
  onError?: (err: AxiosError) => void
) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (assessmentWithOrder: AssessmentWithSectionOrder) => {
      const assessment = removeSectionOrderFromQuestions(assessmentWithOrder);
      return updateAssessment(assessment);
    },
    onSuccess: (_, args) => {
      onSuccess?.(args.name);
      const isArchetype = !!args.archetype?.id;

      queryClient.invalidateQueries({ queryKey: [QuestionnairesQueryKey] });

      queryClient.invalidateQueries({
        queryKey: [
          assessmentsByItemIdQueryKey,
          args.application?.id,
          isArchetype,
        ],
      });
      queryClient.invalidateQueries({
        queryKey: [
          assessmentsByItemIdQueryKey,
          args.archetype?.id,
          isArchetype,
        ],
      });
    },
    onError: onError,
  });
};

export const useDeleteAssessmentMutation = (
  onSuccess?: (name: string) => void,
  onError?: (err: AxiosError) => void
) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (args: {
      assessmentId: number;
      applicationName?: string;
      applicationId?: number;
      archetypeName?: string;
      archetypeId?: number;
    }) => deleteAssessment(args.assessmentId),
    onSuccess: (_, args) => {
      onSuccess?.(args?.applicationName || args?.archetypeName || "Unknown");
    },
    onError: onError,
    // After an error too: the assessment may be gone all the same.
    onSettled: (_data, _error, args) => {
      const isArchetype = args.archetypeId != null;

      queryClient.invalidateQueries({
        queryKey: [assessmentQueryKey, args.assessmentId],
      });
      queryClient.invalidateQueries({ queryKey: [ApplicationsQueryKey] });
      queryClient.invalidateQueries({ queryKey: [ApplicationQueryKey] });
      queryClient.invalidateQueries({ queryKey: [assessmentsQueryKey] });
      if (isArchetype) {
        queryClient.invalidateQueries({ queryKey: [ARCHETYPES_QUERY_KEY] });
        queryClient.invalidateQueries({
          queryKey: [ARCHETYPE_QUERY_KEY, String(args.archetypeId)],
        });
      }

      // Returned, so that the delete is not done until the assessments are read
      // again: until then the page still offers the deleted one.
      return queryClient.invalidateQueries({
        queryKey: [
          assessmentsByItemIdQueryKey,
          isArchetype ? args.archetypeId : args.applicationId,
          isArchetype,
        ],
      });
    },
  });
};

export const useFetchAssessmentById = (id?: number | string) => {
  const { data, isLoading, error, isFetching } = useQuery({
    queryKey: [assessmentQueryKey, id],
    queryFn: () => (id ? getAssessmentById(id) : undefined),
    onError: (error: AxiosError) => console.log("error, ", error),
    enabled: !!id,
    refetchOnWindowFocus: false,
  });
  return {
    assessment: data,
    isFetching: isLoading || isFetching,
    fetchError: error,
  };
};

export const useFetchAssessmentsByItemId = (
  isArchetype: boolean,
  itemId?: number | string
) => {
  const { data, isLoading, error } = useQuery({
    queryKey: [assessmentsByItemIdQueryKey, itemId, isArchetype],
    queryFn: () => getAssessmentsByItemId(isArchetype, itemId),
    onError: (error: AxiosError) => console.log("error, ", error),
    onSuccess: (_data) => {},
    enabled: !!itemId,
  });

  const queryClient = useQueryClient();

  const invalidateAssessmentsQuery = () => {
    queryClient.invalidateQueries({
      queryKey: [assessmentsByItemIdQueryKey, itemId, isArchetype],
    });
  };
  const assessmentsWithOrder: AssessmentWithSectionOrder[] =
    data?.map(addSectionOrderToQuestions) || [];
  return {
    assessments: assessmentsWithOrder,
    isFetching: isLoading,
    fetchError: error,
    invalidateAssessmentsQuery,
  };
};

export const addSectionOrderToQuestions = (
  assessment: Assessment
): AssessmentWithSectionOrder => {
  return {
    ...assessment,
    sections: assessment.sections.map((section) => ({
      ...section,
      questions: section.questions.map((question) => ({
        ...question,
        sectionOrder: section.order,
      })),
    })),
  };
};

const removeSectionOrderFromQuestions = (
  assessmentWithOrder: AssessmentWithSectionOrder
): Assessment => {
  return {
    ...assessmentWithOrder,
    sections: assessmentWithOrder.sections.map((section) => ({
      ...section,
      questions: section.questions.map(({ sectionOrder: _, ...rest }) => rest),
    })),
  };
};

export const useFetchAssessmentsWithArchetypeApplications = () => {
  const { assessments, isFetching: assessmentsLoading } = useFetchAssessments();

  const archetypeQueries = useMemo(() => {
    const uniqueArchetypeIds = new Set(
      assessments.map((assessment) => assessment?.archetype?.id).filter(Boolean)
    );
    return Array.from(uniqueArchetypeIds).map((archetypeId) => ({
      queryKey: ["archetype", archetypeId],
      queryFn: async () => {
        const data = await getArchetypeById(archetypeId);
        return { archetypeId, applications: data.applications };
      },
    }));
  }, [assessments]);

  const archetypesUsedInAnAssessmentQueries = useQueries({
    queries: archetypeQueries,
  });

  const isArchetypesLoading = archetypesUsedInAnAssessmentQueries.some(
    (query) => query.isLoading
  );

  const archetypeApplicationsMap = new Map();
  archetypesUsedInAnAssessmentQueries.forEach(({ data }) => {
    if (data) {
      archetypeApplicationsMap.set(data.archetypeId, data.applications);
    }
  });

  const assessmentsWithArchetypeApplications = assessments.map(
    (assessment) => ({
      ...assessment,
      archetypeApplications:
        archetypeApplicationsMap.get(assessment?.archetype?.id) ?? [],
    })
  );

  return {
    assessmentsWithArchetypeApplications,
    isLoading: assessmentsLoading || isArchetypesLoading,
  };
};
