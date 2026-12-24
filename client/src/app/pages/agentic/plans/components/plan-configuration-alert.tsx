import * as React from "react";
import { useTranslation } from "react-i18next";
import {
  Alert,
  AlertActionLink,
  Content,
  Stack,
  StackItem,
} from "@patternfly/react-core";

import { AdminPaths } from "@app/Paths";
import {
  Agent,
  ConfigurationCheck,
  MigrationPlan,
  ModelProjection,
  getStagesWithUnverifiedModel,
} from "@app/agentic";
import { useLinkComponent } from "@app/hooks/useLinkComponent";

export interface PlanConfigurationAlertProps {
  plan: MigrationPlan;
  checks: ConfigurationCheck[];
  agents: Agent[];
  models: ModelProjection[];
  canViewModels: boolean;
  onEdit?: () => void;
}

interface Issue {
  id: string;
  title: string;
  /** The cause, when the title does not name it. */
  body?: React.ReactNode;
}

export const PlanConfigurationAlert: React.FC<PlanConfigurationAlertProps> = ({
  plan,
  checks,
  agents,
  models,
  canViewModels,
  onEdit,
}) => {
  const { t } = useTranslation();
  const modelsLink = useLinkComponent(AdminPaths.models);
  const issueIds = checks
    .filter((check) => check.status === "issue")
    .map((check) => check.id);
  if (issueIds.length === 0) {
    return null;
  }

  const issues: Issue[] = [];
  if (issueIds.includes("stages")) {
    issues.push({ id: "stages", title: t("agentic.plan.noStagesTitle") });
  }
  if (issueIds.includes("agentModels")) {
    issues.push({
      id: "agentModels",
      title: t("agentic.plan.configurationCheck.agentModels.title"),
      body: t("agentic.plan.configurationCheck.agentModels.noUsable"),
    });
  }
  if (issueIds.includes("models")) {
    issues.push({
      id: "models",
      title: t("agentic.plan.configurationCheck.models.unavailable", {
        count: getStagesWithUnverifiedModel(plan, agents, models).length,
      }),
    });
  }

  const stageAgentRuns = checks.find(
    (check) => check.id === "stageAgentRuns" && check.status === "issue"
  );
  if (stageAgentRuns != null) {
    issues.push({
      id: "stageAgentRuns",
      title: t("agentic.plan.configurationCheck.stageAgentRuns.title"),
      body: t(stageAgentRuns.detailKey, stageAgentRuns.detailValues),
    });
  }

  if (issueIds.includes("ready")) {
    // The controller's message names the stage and the agent that is not ready.
    issues.push({
      id: "ready",
      title: t("agentic.plan.notReadyTitle"),
      body: plan.readiness?.message,
    });
  }

  const hasEdit = onEdit != null && issueIds.includes("stages");
  const hasViewModels =
    canViewModels &&
    (issueIds.includes("agentModels") || issueIds.includes("models"));
  const actionLinks =
    hasEdit || hasViewModels ? (
      <>
        {hasEdit && (
          <AlertActionLink onClick={onEdit}>
            {t("agentic.plan.editPlan")}
          </AlertActionLink>
        )}
        {hasViewModels && (
          <AlertActionLink component={modelsLink}>
            {t("agentic.plan.viewModels")}
          </AlertActionLink>
        )}
      </>
    ) : undefined;

  const [only] = issues;
  return (
    <Alert
      variant="warning"
      isInline
      component="h2"
      title={
        issues.length === 1
          ? only.title
          : t("agentic.plan.configurationIssues", { count: issues.length })
      }
      actionLinks={actionLinks}
    >
      {issues.length === 1 ? (
        only.body
      ) : (
        <Stack hasGutter>
          {issues.map((issue) => (
            <StackItem key={issue.id}>
              <Content component="p">
                <strong>{issue.title}</strong>
              </Content>
              {issue.body != null && (
                <Content component="p">{issue.body}</Content>
              )}
            </StackItem>
          ))}
        </Stack>
      )}
    </Alert>
  );
};
