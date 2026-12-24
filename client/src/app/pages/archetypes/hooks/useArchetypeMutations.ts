import { useContext } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AxiosError } from "axios";
import { useTranslation } from "react-i18next";

import type { Archetype, TargetProfile } from "@app/api/models";
import { NotificationsContext } from "@app/components/NotificationsContext";
import {
  ARCHETYPES_QUERY_KEY,
  ARCHETYPE_QUERY_KEY,
  useCreateArchetypeMutation,
  useDeleteArchetypeMutation,
  useUpdateArchetypeMutation,
  useWriteTargetProfilesMutation,
} from "@app/queries/archetypes";
import { useDeleteAssessmentMutation } from "@app/queries/assessments";
import { useDeleteReviewMutation } from "@app/queries/reviews";
import { getAxiosErrorMessage } from "@app/utils/utils";

export interface UseArchetypeMutationsOptions {
  onActionSuccess?: () => void;
  onActionFail?: () => void;
}

export const useArchetypeMutations = ({
  onActionSuccess = () => {},
  onActionFail = () => {},
}: UseArchetypeMutationsOptions = {}) => {
  const { t } = useTranslation();
  const { pushNotification } = useContext(NotificationsContext);
  const queryClient = useQueryClient();

  // Common error handler
  const onError = (error: AxiosError) => {
    pushNotification({
      title: getAxiosErrorMessage(error),
      variant: "danger",
    });
    onActionFail();
  };

  // Create archetype success handler
  const onCreateSuccess = (archetype: Archetype) => {
    pushNotification({
      title: t("toastr.success.createWhat", {
        type: t("terms.archetype"),
        what: archetype.name,
      }),
      variant: "success",
    });
    onActionSuccess();
  };

  // Update archetype success handler
  const onUpdateSuccess = (_updatedArchetype: Archetype) => {
    pushNotification({
      title: t("toastr.success.save", {
        type: t("terms.archetype"),
      }),
      variant: "success",
    });
    onActionSuccess();
  };

  // Delete archetype success handler
  const onDeleteSuccess = (archetypeDeleted: Archetype) => {
    pushNotification({
      title: t("toastr.success.deletedWhat", {
        what: archetypeDeleted.name,
        type: t("terms.archetype"),
      }),
      variant: "success",
    });
  };

  // Delete review success handler
  const onDeleteReviewSuccess = (name: string) => {
    pushNotification({
      title: t("toastr.success.reviewDiscarded", {
        application: name,
      }),
      variant: "success",
    });
  };

  // Mutations
  const { mutate: createArchetype } = useCreateArchetypeMutation(
    onCreateSuccess,
    onError
  );

  const { mutate: updateArchetype } = useUpdateArchetypeMutation(
    onUpdateSuccess,
    onError
  );

  const { mutate: deleteArchetype } = useDeleteArchetypeMutation(
    onDeleteSuccess,
    onError
  );

  const { mutateAsync: deleteAssessment } = useDeleteAssessmentMutation();
  const { mutateAsync: deleteReview } = useDeleteReviewMutation(
    onDeleteReviewSuccess,
    onError
  );

  // Discard assessment function
  const discardAssessment = (archetype: Archetype) => {
    if (!archetype.assessments) {
      return;
    }
    Promise.all(
      archetype.assessments.map((assessment) =>
        deleteAssessment({
          assessmentId: assessment.id,
          archetypeId: archetype.id,
        })
      )
    )
      .then(() => {
        pushNotification({
          title: t("toastr.success.assessmentDiscarded", {
            application: archetype.name,
          }),
          variant: "success",
        });
      })
      .catch((error) => {
        console.error("Error while deleting assessments:", error);
        pushNotification({
          title: getAxiosErrorMessage(error as AxiosError),
          variant: "danger",
        });
      });
  };

  // Discard review function
  const discardReview = (archetype: Archetype) => {
    if (!archetype.review?.id) {
      return;
    }
    deleteReview({
      id: archetype.review.id,
      name: archetype.name,
    })
      .then(() => {
        queryClient.invalidateQueries({ queryKey: [ARCHETYPES_QUERY_KEY] });
        queryClient.invalidateQueries({
          queryKey: [ARCHETYPE_QUERY_KEY, String(archetype.id)],
        });
      })
      .catch((error) => {
        console.error("Error while deleting review:", error);
        pushNotification({
          title: getAxiosErrorMessage(error as AxiosError),
          variant: "danger",
        });
      });
  };

  const { deleteTargetProfile } = useTargetProfileMutation();

  return {
    createArchetype,
    updateArchetype,
    deleteArchetype,
    discardAssessment,
    discardReview,
    deleteTargetProfile,
  };
};

export type TargetProfileChanges = Partial<Omit<TargetProfile, "id">>;

/**
 * Creates, changes or deletes one target profile. The caller of a create or a
 * change says what follows a success; after a failure its dialog stays open.
 */
export const useTargetProfileMutation = () => {
  const { t } = useTranslation();
  const { pushNotification } = useContext(NotificationsContext);
  const { mutate, isPending } = useWriteTargetProfilesMutation(
    ({ deleted }) => {
      if (!deleted) return;
      pushNotification({
        title: t("toastr.success.targetProfileDeletedNamed", {
          profile: deleted.name,
        }),
        variant: "success",
      });
    },
    (error) =>
      pushNotification({
        title: getAxiosErrorMessage(error),
        variant: "danger",
      })
  );

  const createTargetProfile = (
    archetype: Archetype,
    profile: Omit<TargetProfile, "id">,
    onSuccess: () => void
  ) =>
    mutate(
      {
        archetype,
        isCreate: true,
        affectsPlans: true,
        change: (profiles) => [...profiles, { ...profile, id: 0 }],
      },
      { onSuccess }
    );

  /**
   * Changes only the given fields of the profile that the Hub has now. If the
   * profile was deleted meanwhile, nothing is saved and `onGone` runs.
   */
  const updateTargetProfile = (
    archetype: Archetype,
    profile: TargetProfile,
    changes: TargetProfileChanges,
    { onSuccess, onGone }: { onSuccess: () => void; onGone: () => void }
  ) =>
    mutate(
      {
        archetype,
        change: (profiles) =>
          profiles.some(({ id }) => id === profile.id)
            ? profiles.map((current) =>
                current.id === profile.id ? { ...current, ...changes } : current
              )
            : undefined,
        affectsPlans: changes.name != null && changes.name !== profile.name,
      },
      {
        onSuccess: (isSaved) => {
          if (isSaved) {
            onSuccess();
            return;
          }
          pushNotification({
            title: t("toastr.fail.targetProfileGone", {
              profile: profile.name,
            }),
            variant: "danger",
          });
          onGone();
        },
      }
    );

  const deleteTargetProfile = (archetype: Archetype, profile: TargetProfile) =>
    mutate({
      archetype,
      deleted: profile,
      affectsPlans: true,
      change: (profiles) => profiles.filter(({ id }) => id !== profile.id),
    });

  return {
    createTargetProfile,
    updateTargetProfile,
    deleteTargetProfile,
    isPending,
  };
};
