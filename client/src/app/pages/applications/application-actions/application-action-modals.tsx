import * as React from "react";
import { Trans, useTranslation } from "react-i18next";
import {
  ButtonVariant,
  Modal,
  ModalBody,
  ModalHeader,
} from "@patternfly/react-core";

import { Ref } from "@app/api/models";
import { ApplicationDependenciesForm } from "@app/components/ApplicationDependenciesFormContainer/ApplicationDependenciesForm";
import { ConfirmDialog } from "@app/components/ConfirmDialog";

import { ApplicationFormModal } from "../application-form";
import { ApplicationIdentityModal } from "../application-identity-form/application-identity-modal";
import { GenerateAssetsWizard } from "../generate-assets-wizard";
import { RetrieveConfigWizard } from "../retrieve-config-wizard";
import { DecoratedApplication } from "../useDecoratedApplications";

interface ArchetypeOverride {
  application: DecoratedApplication;
  archetypes: Ref[];
}

export interface ApplicationActionModalsProps {
  applicationToSave: "create" | DecoratedApplication | null;
  onSaveClose: () => void;
  dependenciesToManage: DecoratedApplication | null;
  onDependenciesClose: () => void;
  credentialsToManage: DecoratedApplication[] | null;
  onCredentialsClose: () => void;
  retrieveConfigApplications: DecoratedApplication[] | null;
  onRetrieveConfigClose: () => void;
  generateAssetsApplication: DecoratedApplication | null;
  onGenerateAssetsClose: () => void;
  applicationsToDelete: DecoratedApplication[];
  onDeleteClose: () => void;
  onDeleteConfirm: () => void;
  isDeleting: boolean;
  analysisToCancel: DecoratedApplication | null;
  onCancelAnalysisClose: () => void;
  onCancelAnalysisConfirm: () => void;
  tasksToCancel: DecoratedApplication[];
  onCancelTasksClose: () => void;
  onCancelTasksConfirm: () => void;
  assessmentToDiscard: DecoratedApplication | null;
  onDiscardAssessmentClose: () => void;
  onDiscardAssessmentConfirm: () => void;
  reviewToDiscard: DecoratedApplication | null;
  onDiscardReviewClose: () => void;
  onDiscardReviewConfirm: () => void;
  reviewToEdit: number | null;
  onEditReviewClose: () => void;
  onEditReviewConfirm: () => void;
  reviewOverride: ArchetypeOverride | null;
  onReviewOverrideClose: () => void;
  onReviewOverrideConfirm: () => void;
  assessmentOverride: ArchetypeOverride | null;
  onAssessmentOverrideClose: () => void;
  onAssessmentOverrideConfirm: () => void;
  onViewArchetypes: () => void;
}

const archetypeNames = (override: ArchetypeOverride | null) =>
  override?.archetypes.map((archetype) => archetype.name).join(", ") ||
  "Archetype name";

export const ApplicationActionModals: React.FC<ApplicationActionModalsProps> = (
  props
) => {
  const { t } = useTranslation();
  const {
    applicationToSave,
    dependenciesToManage,
    retrieveConfigApplications,
    generateAssetsApplication,
    applicationsToDelete,
    tasksToCancel,
  } = props;
  const cancelAnalysisTitle = t("dialog.title.cancelWithName", {
    what: t("terms.analysis").toLowerCase(),
    name: props.analysisToCancel?.name,
  });

  return (
    <>
      <ApplicationFormModal
        isOpen={applicationToSave !== null}
        application={applicationToSave !== "create" ? applicationToSave : null}
        onClose={props.onSaveClose}
      />
      <ApplicationIdentityModal
        applications={props.credentialsToManage}
        onClose={props.onCredentialsClose}
      />
      <RetrieveConfigWizard
        key={
          retrieveConfigApplications
            ? "retrieve-config-open"
            : "retrieve-config-closed"
        }
        applications={retrieveConfigApplications ?? undefined}
        isOpen={!!retrieveConfigApplications}
        onClose={props.onRetrieveConfigClose}
      />
      <GenerateAssetsWizard
        key={
          generateAssetsApplication
            ? "generate-assets-open"
            : "generate-assets-closed"
        }
        application={generateAssetsApplication ?? undefined}
        isOpen={!!generateAssetsApplication}
        onClose={props.onGenerateAssetsClose}
      />

      {dependenciesToManage && (
        <Modal isOpen variant="medium" onClose={props.onDependenciesClose}>
          <ModalHeader
            title={t("composed.manageDependenciesFor", {
              what: dependenciesToManage.name,
            })}
          />
          <ModalBody>
            <ApplicationDependenciesForm
              application={dependenciesToManage._}
              onCancel={props.onDependenciesClose}
            />
          </ModalBody>
        </Modal>
      )}

      <ConfirmDialog
        title={t(
          applicationsToDelete.length > 1
            ? "dialog.title.delete"
            : "dialog.title.deleteWithName",
          {
            what:
              applicationsToDelete.length > 1
                ? t("terms.application(s)").toLowerCase()
                : t("terms.application").toLowerCase(),
            name:
              applicationsToDelete.length === 1 && applicationsToDelete[0].name,
          }
        )}
        titleIconVariant={"warning"}
        isOpen={applicationsToDelete.length > 0}
        message={`${
          applicationsToDelete.length > 1
            ? t("dialog.message.applicationsBulkDelete")
            : ""
        } ${t("dialog.message.delete")}`}
        aria-label="Applications bulk delete"
        confirmBtnVariant={ButtonVariant.danger}
        confirmBtnLabel={t("actions.delete")}
        cancelBtnLabel={t("actions.cancel")}
        inProgress={props.isDeleting}
        onCancel={props.onDeleteClose}
        onClose={props.onDeleteClose}
        onConfirm={props.onDeleteConfirm}
      />
      <ConfirmDialog
        title={cancelAnalysisTitle}
        titleIconVariant="warning"
        isOpen={props.analysisToCancel != null}
        message={t("dialog.message.cancel")}
        aria-label={cancelAnalysisTitle}
        confirmBtnVariant={ButtonVariant.danger}
        confirmBtnLabel={t("actions.cancelAnalysis")}
        // Two buttons that start with Cancel would be easy to mix up.
        cancelBtnLabel={t("actions.keepRunning")}
        onCancel={props.onCancelAnalysisClose}
        onClose={props.onCancelAnalysisClose}
        onConfirm={props.onCancelAnalysisConfirm}
      />
      <ConfirmDialog
        title={t(
          tasksToCancel.length > 1
            ? "dialog.title.cancel"
            : "dialog.title.cancelWithName",
          {
            what:
              tasksToCancel.length > 1
                ? t("terms.tasks").toLowerCase()
                : t("terms.task").toLowerCase(),
            name: tasksToCancel.length === 1 && tasksToCancel[0].name,
          }
        )}
        titleIconVariant={"warning"}
        isOpen={tasksToCancel.length > 0}
        message={`${
          tasksToCancel.length > 1 ? t("dialog.message.TasksBulkCancel") : ""
        } ${t("dialog.message.cancel")}`}
        aria-label="Tasks bulk cancel"
        confirmBtnVariant={ButtonVariant.danger}
        confirmBtnLabel={t("actions.cancelTasks")}
        cancelBtnLabel={t("actions.cancel")}
        onCancel={props.onCancelTasksClose}
        onClose={props.onCancelTasksClose}
        onConfirm={props.onCancelTasksConfirm}
      />
      <ConfirmDialog
        title={t("dialog.title.discard", {
          what: t("terms.assessment").toLowerCase(),
        })}
        titleIconVariant={"warning"}
        isOpen={props.assessmentToDiscard !== null}
        message={
          <span>
            <Trans
              i18nKey="dialog.message.discardAssessment"
              values={{
                applicationName: props.assessmentToDiscard?.name,
              }}
            />
          </span>
        }
        confirmBtnVariant={ButtonVariant.primary}
        confirmBtnLabel={t("actions.continue")}
        cancelBtnLabel={t("actions.cancel")}
        onCancel={props.onDiscardAssessmentClose}
        onClose={props.onDiscardAssessmentClose}
        onConfirm={props.onDiscardAssessmentConfirm}
      />
      <ConfirmDialog
        title={t("dialog.title.discard", {
          what: t("terms.review").toLowerCase(),
        })}
        titleIconVariant={"warning"}
        isOpen={props.reviewToDiscard !== null}
        message={
          <span>
            <Trans
              i18nKey="dialog.message.discardReview"
              values={{
                applicationName: props.reviewToDiscard?.name,
              }}
            />
          </span>
        }
        confirmBtnVariant={ButtonVariant.primary}
        confirmBtnLabel={t("actions.continue")}
        cancelBtnLabel={t("actions.cancel")}
        onCancel={props.onDiscardReviewClose}
        onClose={props.onDiscardReviewClose}
        onConfirm={props.onDiscardReviewConfirm}
      />
      <ConfirmDialog
        title={t("composed.editQuestion", {
          what: t("terms.review").toLowerCase(),
        })}
        titleIconVariant={"warning"}
        isOpen={props.reviewToEdit !== null}
        message={t("message.editApplicationReviewConfirmation")}
        confirmBtnVariant={ButtonVariant.primary}
        confirmBtnLabel={t("actions.continue")}
        cancelBtnLabel={t("actions.cancel")}
        onCancel={props.onEditReviewClose}
        onClose={props.onEditReviewClose}
        onConfirm={props.onEditReviewConfirm}
      />
      <ConfirmDialog
        title={t("composed.new", {
          what: t("terms.review").toLowerCase(),
        })}
        alertMessage={t("message.overrideArchetypeReviewDescription", {
          name: props.reviewOverride?.application.name,
          what: archetypeNames(props.reviewOverride),
        })}
        message={t("message.overrideArchetypeReviewConfirmation")}
        titleIconVariant={"warning"}
        isOpen={props.reviewOverride !== null}
        confirmBtnVariant={ButtonVariant.primary}
        confirmBtnLabel={t("actions.override")}
        cancelBtnLabel={t("actions.cancel")}
        onCancel={props.onReviewOverrideClose}
        onClose={props.onReviewOverrideClose}
        onConfirm={props.onReviewOverrideConfirm}
      />
      <ConfirmDialog
        title={t("composed.new", {
          what: t("terms.assessment").toLowerCase(),
        })}
        alertMessage={t("message.overrideAssessmentDescription", {
          name: props.assessmentOverride?.application.name,
          what: archetypeNames(props.assessmentOverride),
        })}
        message={t("message.overrideAssessmentConfirmation")}
        titleIconVariant={"warning"}
        isOpen={props.assessmentOverride !== null}
        confirmBtnVariant={ButtonVariant.primary}
        confirmBtnLabel={t("actions.override")}
        cancelBtnLabel={t("actions.cancel")}
        customActionLabel={t("actions.viewArchetypes")}
        onCancel={props.onAssessmentOverrideClose}
        onClose={props.onAssessmentOverrideClose}
        onCustomAction={props.onViewArchetypes}
        onConfirm={props.onAssessmentOverrideConfirm}
      />
    </>
  );
};
