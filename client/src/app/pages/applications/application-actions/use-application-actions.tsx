import { useContext, useState } from "react";
import { AxiosError } from "axios";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { DropdownItemProps } from "@patternfly/react-core";

import { Paths } from "@app/Paths";
import { Ref } from "@app/api/models";
import { getArchetypeById } from "@app/api/rest";
import { useHasSomeScopes } from "@app/auth";
import { NotificationsContext } from "@app/components/NotificationsContext";
import { useBulkDeleteApplicationMutation } from "@app/queries/applications";
import { useDeleteAssessmentMutation } from "@app/queries/assessments";
import { useDeleteReviewMutation } from "@app/queries/reviews";
import {
  TaskStates,
  useCancelTaskMutation,
  useCancelTasksMutation,
} from "@app/queries/tasks";
import {
  analysesReadScopes,
  applicationsWriteScopes,
  assessmentWriteScopes,
  credentialsReadScopes,
  dependenciesWriteScopes,
  reviewsWriteScopes,
  tasksReadScopes,
  tasksWriteScopes,
} from "@app/scopes";
import { formatPath, getAxiosErrorMessage } from "@app/utils/utils";

import { DecoratedApplication } from "../useDecoratedApplications";

import {
  ApplicationActionModals,
  ApplicationActionModalsProps,
} from "./application-action-modals";

export type ApplicationAction = {
  itemKey: string;
  title: string;
} & Pick<
  DropdownItemProps,
  "onClick" | "isDisabled" | "isAriaDisabled" | "isDanger" | "tooltipProps"
>;

/** The menu's groups in order. A falsy entry is an action the user cannot take. */
export type ApplicationActionGroups = Array<Array<ApplicationAction | Falsy>>;

/** Actions that another feature adds to the menu. */
export interface ApplicationActionSlots {
  /** A group of its own, right after Edit. */
  afterEdit?: Array<ApplicationAction | Falsy>;
  /** Added to the group of Manage dependencies and Manage credentials. */
  manage?: Array<ApplicationAction | Falsy>;
}

export const isTaskCancellable = (application: DecoratedApplication) => {
  const task = application.tasks.currentAnalyzer;
  return !!task && !TaskStates.Terminal.includes(task?.state ?? "");
};

const isUsableId = (id: number | undefined): id is number =>
  id != null && Number.isInteger(id) && id > 0;

interface ApplicationActionsOptions {
  onDeleted?: () => void;
}

/**
 * The actions on applications, with their dialogs and notifications, for the
 * inventory and the application details page. The page must render `modals`.
 */
export const useApplicationActions = ({
  onDeleted,
}: ApplicationActionsOptions = {}) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { pushNotification } = useContext(NotificationsContext);

  const applicationWriteAccess = useHasSomeScopes(applicationsWriteScopes);
  const assessmentWriteAccess = useHasSomeScopes(assessmentWriteScopes);
  const reviewsWriteAccess = useHasSomeScopes(reviewsWriteScopes);
  const dependenciesWriteAccess = useHasSomeScopes(dependenciesWriteScopes);
  const credentialsReadAccess = useHasSomeScopes(credentialsReadScopes);
  const analysesReadAccess = useHasSomeScopes(analysesReadScopes);
  const tasksReadAccess = useHasSomeScopes(tasksReadScopes);
  const tasksWriteAccess = useHasSomeScopes(tasksWriteScopes);

  const [applicationToSave, setApplicationToSave] = useState<
    "create" | DecoratedApplication | null
  >(null);
  const [dependenciesToManage, setDependenciesToManage] =
    useState<DecoratedApplication | null>(null);
  const [credentialsToManage, setCredentialsToManage] = useState<
    DecoratedApplication[] | null
  >(null);
  const [retrieveConfigApplications, setRetrieveConfigApplications] = useState<
    DecoratedApplication[] | null
  >(null);
  const [generateAssetsApplication, setGenerateAssetsApplication] =
    useState<DecoratedApplication | null>(null);
  const [applicationsToDelete, setApplicationsToDelete] = useState<
    DecoratedApplication[]
  >([]);
  const [tasksToCancel, setTasksToCancel] = useState<DecoratedApplication[]>(
    []
  );
  const [analysisToCancel, setAnalysisToCancel] =
    useState<DecoratedApplication | null>(null);
  const [assessmentToDiscard, setAssessmentToDiscard] =
    useState<DecoratedApplication | null>(null);
  const [reviewToDiscard, setReviewToDiscard] =
    useState<DecoratedApplication | null>(null);
  const [reviewToEdit, setReviewToEdit] = useState<number | null>(null);
  const [assessmentOverride, setAssessmentOverride] = useState<{
    application: DecoratedApplication;
    archetypes: Ref[];
  } | null>(null);
  const [reviewOverride, setReviewOverride] = useState<{
    application: DecoratedApplication;
    archetypes: Ref[];
  } | null>(null);

  const notifyError = (error: AxiosError) =>
    pushNotification({ title: getAxiosErrorMessage(error), variant: "danger" });

  const { mutate: deleteReview } = useDeleteReviewMutation(
    (name) =>
      pushNotification({
        title: t("toastr.success.reviewDiscarded", { application: name }),
        variant: "success",
      }),
    (error) => {
      console.error("Error while deleting review:", error);
      notifyError(error);
    }
  );

  const { mutateAsync: deleteAssessment } = useDeleteAssessmentMutation();
  const discardAssessments = ({
    id,
    name,
    assessments = [],
  }: DecoratedApplication) =>
    Promise.all(
      assessments.map((assessment) =>
        deleteAssessment({ assessmentId: assessment.id, applicationId: id })
      )
    )
      .then(() =>
        pushNotification({
          title: t("toastr.success.assessmentDiscarded", { application: name }),
          variant: "success",
        })
      )
      .catch((error) => {
        console.error("Error while deleting assessments:", error);
        notifyError(error as AxiosError);
      });

  const { mutate: bulkDeleteApplication, isLoading: isDeleting } =
    useBulkDeleteApplicationMutation(
      (appIDCount) => {
        pushNotification({
          title:
            applicationsToDelete.length === 1
              ? t("toastr.success.applicationDeleted", {
                  appName: applicationsToDelete[0].name,
                })
              : t("toastr.success.applicationsDeleted", { appIDCount }),
          variant: "success",
        });
        setApplicationsToDelete([]);
        onDeleted?.();
      },
      (error) => {
        notifyError(error);
        setApplicationsToDelete([]);
      }
    );

  const { mutate: cancelTask } = useCancelTaskMutation(
    () =>
      pushNotification({ title: "Task", message: "Canceled", variant: "info" }),
    () =>
      pushNotification({
        title: "Task",
        message: "Cancelation failed.",
        variant: "danger",
      })
  );
  const { mutate: cancelTasks } = useCancelTasksMutation(
    () =>
      pushNotification({
        title: "Tasks",
        message: "Canceled",
        variant: "info",
      }),
    () =>
      pushNotification({
        title: "Tasks",
        message: "Cancelation failed.",
        variant: "danger",
      })
  );

  const cancelAnalysis = (application: DecoratedApplication) => {
    const taskId = application.tasks.currentAnalyzer?.id;
    if (taskId != null) cancelTask(taskId);
  };
  const cancelRunningAnalyses = (applications: DecoratedApplication[]) =>
    cancelTasks(
      applications
        .map((application) => application.tasks.currentAnalyzer?.id)
        .filter((id): id is number => id != null)
    );

  const navToAssessment = (application: DecoratedApplication) => {
    if (isUsableId(application.id)) {
      navigate(
        formatPath(Paths.applicationAssessmentActions, {
          applicationId: application.id,
        })
      );
    }
  };

  const navToReview = (application: DecoratedApplication) =>
    navigate(
      formatPath(Paths.applicationsReview, { applicationId: application.id })
    );

  const assess = (application: DecoratedApplication) => {
    if (!isUsableId(application.id)) return;
    const archetypes = application.archetypes ?? [];
    const { directStatus, inheritedStatus } = application.assessmentStatus;
    if (
      archetypes.length === 0 ||
      directStatus === "partial" ||
      directStatus === "complete" ||
      inheritedStatus === "none"
    ) {
      navToAssessment(application);
    } else {
      setAssessmentOverride({ application, archetypes });
    }
  };

  const review = async (application: DecoratedApplication) => {
    const archetypes = application.archetypes ?? [];
    if (archetypes.length === 0) {
      if (application.review) setReviewToEdit(application.id);
      else navToReview(application);
      return;
    }
    for (const archetypeRef of archetypes) {
      try {
        const archetype = await getArchetypeById(archetypeRef.id);
        if (archetype?.review) {
          setReviewOverride({ application, archetypes });
          break;
        } else if (application.review) {
          setReviewToEdit(application.id);
        } else {
          navToReview(application);
        }
      } catch (error) {
        console.error(
          `Error fetching archetype with ID ${archetypeRef.id}:`,
          error
        );
        pushNotification({ title: t("terms.error"), variant: "danger" });
      }
    }
  };

  const getActionGroups = (
    application: DecoratedApplication,
    slots: ApplicationActionSlots = {}
  ): ApplicationActionGroups => [
    [
      applicationWriteAccess && {
        title: t("actions.edit"),
        itemKey: "edit",
        onClick: () => setApplicationToSave(application),
      },
    ],
    slots.afterEdit ?? [],
    [
      assessmentWriteAccess && {
        title: t("actions.assess"),
        itemKey: "assess",
        onClick: () => assess(application),
      },
      assessmentWriteAccess &&
        (application.assessments?.length ?? 0) > 0 && {
          title: t("actions.discardAssessment"),
          itemKey: "discardAssessment",
          onClick: () => setAssessmentToDiscard(application),
        },
      reviewsWriteAccess && {
        title: t("actions.review"),
        itemKey: "review",
        onClick: () => review(application),
      },
      reviewsWriteAccess &&
        application.review && {
          title: t("actions.discardReview"),
          itemKey: "discardReview",
          onClick: () => setReviewToDiscard(application),
        },
    ],
    [
      dependenciesWriteAccess && {
        title: t("actions.manageDependencies"),
        itemKey: "manageDependencies",
        onClick: () => setDependenciesToManage(application),
      },
      credentialsReadAccess &&
        applicationWriteAccess && {
          title: t("actions.manageCredentials"),
          itemKey: "manageCredentials",
          onClick: () => setCredentialsToManage([application]),
        },
      ...(slots.manage ?? []),
    ],
    [
      analysesReadAccess &&
        !!application.tasks.currentAnalyzer && {
          title: t("actions.analysisDetails"),
          itemKey: "analysisDetails",
          onClick: () => {
            const taskId = application.tasks.currentAnalyzer?.id;
            if (taskId != null && application.id != null) {
              navigate(
                formatPath(Paths.applicationsAnalysisDetails, {
                  applicationId: application.id,
                  taskId,
                })
              );
            }
          },
        },
      tasksReadAccess &&
        tasksWriteAccess &&
        isTaskCancellable(application) && {
          title: t("actions.cancelAnalysis"),
          itemKey: "cancelAnalysis",
          onClick: () => setAnalysisToCancel(application),
        },
    ],
    [
      applicationWriteAccess &&
        tasksWriteAccess && {
          title: t("actions.retrieveConfigurations"),
          itemKey: "retrieveConfigurations",
          onClick: () => setRetrieveConfigApplications([application]),
          isDisabled: !application.isReadyForRetrieveConfigurations,
        },
      applicationWriteAccess &&
        tasksWriteAccess && {
          title: t("actions.generateAssets"),
          itemKey: "generateAssets",
          onClick: () => setGenerateAssetsApplication(application),
          isDisabled: !application.isReadyForGenerateAssets,
        },
    ],
    [
      applicationWriteAccess && {
        title: t("actions.delete"),
        itemKey: "delete",
        onClick: () => setApplicationsToDelete([application]),
        isDanger: true,
      },
    ],
  ];

  const modalProps: ApplicationActionModalsProps = {
    applicationToSave,
    onSaveClose: () => setApplicationToSave(null),
    dependenciesToManage,
    onDependenciesClose: () => setDependenciesToManage(null),
    credentialsToManage,
    onCredentialsClose: () => setCredentialsToManage(null),
    retrieveConfigApplications,
    onRetrieveConfigClose: () => setRetrieveConfigApplications(null),
    generateAssetsApplication,
    onGenerateAssetsClose: () => setGenerateAssetsApplication(null),
    applicationsToDelete,
    onDeleteClose: () => setApplicationsToDelete([]),
    onDeleteConfirm: () => {
      bulkDeleteApplication({
        ids: applicationsToDelete.map((application) => application.id),
      });
    },
    isDeleting,
    analysisToCancel,
    onCancelAnalysisClose: () => setAnalysisToCancel(null),
    onCancelAnalysisConfirm: () => {
      if (analysisToCancel != null) cancelAnalysis(analysisToCancel);
      setAnalysisToCancel(null);
    },
    tasksToCancel,
    onCancelTasksClose: () => setTasksToCancel([]),
    onCancelTasksConfirm: () => {
      if (tasksToCancel.length === 1) cancelAnalysis(tasksToCancel[0]);
      else cancelRunningAnalyses(tasksToCancel);
      setTasksToCancel([]);
    },
    assessmentToDiscard,
    onDiscardAssessmentClose: () => setAssessmentToDiscard(null),
    onDiscardAssessmentConfirm: () => {
      if (assessmentToDiscard) discardAssessments(assessmentToDiscard);
      setAssessmentToDiscard(null);
    },
    reviewToDiscard,
    onDiscardReviewClose: () => setReviewToDiscard(null),
    onDiscardReviewConfirm: () => {
      if (reviewToDiscard?.review) {
        deleteReview({
          id: reviewToDiscard.review.id,
          name: reviewToDiscard.name,
        });
      }
      setReviewToDiscard(null);
    },
    reviewToEdit,
    onEditReviewClose: () => setReviewToEdit(null),
    onEditReviewConfirm: () => {
      navigate(
        formatPath(Paths.applicationsReview, { applicationId: reviewToEdit })
      );
      setReviewToEdit(null);
    },
    reviewOverride,
    onReviewOverrideClose: () => setReviewOverride(null),
    onReviewOverrideConfirm: () => {
      if (reviewOverride) navToReview(reviewOverride.application);
      setReviewOverride(null);
    },
    assessmentOverride,
    onAssessmentOverrideClose: () => setAssessmentOverride(null),
    onAssessmentOverrideConfirm: () => {
      setAssessmentOverride(null);
      if (assessmentOverride) navToAssessment(assessmentOverride.application);
    },
    onViewArchetypes: () => {
      const applicationId = assessmentOverride?.application.id;
      const archetypeId = assessmentOverride?.archetypes[0]?.id;
      if (isUsableId(applicationId) && isUsableId(archetypeId)) {
        navigate(
          formatPath(Paths.viewArchetypes, { applicationId, archetypeId })
        );
      }
    },
  };

  return {
    getActionGroups,
    createApplication: () => setApplicationToSave("create"),
    editApplication: (application: DecoratedApplication) =>
      setApplicationToSave(application),
    deleteApplications: setApplicationsToDelete,
    cancelAnalyses: (applications: DecoratedApplication[]) =>
      setTasksToCancel(applications.filter(isTaskCancellable)),
    manageCredentials: setCredentialsToManage,
    retrieveConfigurations: setRetrieveConfigApplications,
    modals: <ApplicationActionModals {...modalProps} />,
    /** A dialog with unsaved input is open. */
    isFormOpen:
      applicationToSave != null ||
      credentialsToManage != null ||
      generateAssetsApplication != null,
    isDeleting,
  };
};
