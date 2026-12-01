import * as React from "react";
import { useTranslation } from "react-i18next";
import { Alert, AlertActionLink, Content } from "@patternfly/react-core";

import { HubRef } from "@app/agentic";

/**
 * The Details alert of a stage with nothing to decide on this page, in a
 * run on several applications: other applications failed or wait (with
 * "Show {application}" in `pointer`, and their names), or the agent runs
 * could not be read, so it is unknown which application needs a person (no
 * `pointer`). It names the others, so that it does not read as the shown
 * application's own failure.
 */
export const StageAttentionPointer: React.FC<{
  kind: "approval" | "failed";
  stageName: string;
  /** The one application that needs a person, when only one does. */
  applicationName?: string;
  /**
   * "Show {application}": selects the first application that needs a
   * person (`application`) of those that do (`applications`).
   */
  pointer?: { application: HubRef; applications: HubRef[]; onShow: () => void };
}> = ({ kind, stageName, applicationName, pointer }) => {
  const { t } = useTranslation();
  const others = pointer != null && pointer.applications.length > 1;
  const title =
    applicationName == null
      ? others
        ? t(
            kind === "failed"
              ? "agentic.stageAttention.failedForOtherApplications"
              : "agentic.stageAttention.approvalForOtherApplications",
            { stage: stageName, count: pointer.applications.length }
          )
        : kind === "failed"
          ? t("agentic.stageAttention.failedTitle", { stage: stageName })
          : t("agentic.stageAttention.approvalTitle", { stage: stageName })
      : kind === "failed"
        ? t("agentic.stageAttention.failedForApplication", {
            stage: stageName,
            application: applicationName,
          })
        : t("agentic.stageAttention.approvalTitleForApplication", {
            stage: stageName,
            application: applicationName,
          });
  return (
    <Alert
      isInline
      isPlain
      isLiveRegion
      component="h2"
      variant={kind === "failed" ? "danger" : "warning"}
      title={title}
      actionLinks={
        pointer != null ? (
          <AlertActionLink onClick={pointer.onShow}>
            {t("agentic.stageAttention.showApplication", {
              application: pointer.application.name,
            })}
          </AlertActionLink>
        ) : undefined
      }
    >
      {applicationName == null && others && (
        <Content component="p">
          {t(
            kind === "failed"
              ? "agentic.stageAttention.failedApplications"
              : "agentic.stageAttention.approvalApplications",
            { applications: pointer.applications.map(({ name }) => name) }
          )}
        </Content>
      )}
    </Alert>
  );
};
