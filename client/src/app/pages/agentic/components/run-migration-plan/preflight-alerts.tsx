import * as React from "react";
import { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { Alert, Content } from "@patternfly/react-core";

import { EntityRef, PlanRunBlocker } from "@app/agentic";

/** Why a plan cannot run: its row's reason and its line in the alert. */
export const planRunBlockerReason = (
  blocker: PlanRunBlocker,
  t: TFunction
): string => {
  switch (blocker.kind) {
    case "noModel":
      return t("agentic.execution.preflightReason.noModel", {
        agent: blocker.agent.name,
      });
    case "severalModels":
      return t("agentic.execution.preflightReason.severalModels", {
        agent: blocker.agent.name,
        models: blocker.models.join(", "),
      });
    case "missingParameter":
      return t("agentic.execution.preflightReason.missingParameter", {
        agent: blocker.agent.name,
        parameter: blocker.parameter,
      });
    case "notReady":
      return blocker.message != null
        ? t("agentic.execution.preflightReason.notReady", {
            reason: blocker.message,
          })
        : t("agentic.execution.preflightReason.notReadyNoReason");
  }
};

/** The migration views could not be loaded: nothing can be checked. */
export const PreflightUnavailableAlert: React.FC = () => {
  const { t } = useTranslation();
  return (
    <Alert
      isInline
      variant="danger"
      component="h2"
      title={t("agentic.execution.unavailableTitle")}
    >
      {t("agentic.execution.unavailableDescription")}
    </Alert>
  );
};

/** No selected application can start; each row says why. */
export const NoneReadyAlert: React.FC<{ isFixedPlan: boolean }> = ({
  isFixedPlan,
}) => {
  const { t } = useTranslation();
  return (
    <Alert
      isInline
      variant="danger"
      component="h2"
      title={
        isFixedPlan
          ? t("agentic.execution.noneReadyPlanTitle")
          : t("agentic.execution.noneReadyTitle")
      }
    >
      {isFixedPlan
        ? t("agentic.execution.noneReadyPlanDescription")
        : t("agentic.execution.noneReadyDescription")}
    </Alert>
  );
};

/**
 * Plans Run would start that cannot run (a stage Agent that would fail its
 * stage, or a plan the Hub reports not Ready).
 */
export const PlanBlockersAlert: React.FC<{
  blockers: { plan: EntityRef; blocker: PlanRunBlocker }[];
}> = ({ blockers }) => {
  const { t } = useTranslation();
  return (
    <Alert
      isInline
      variant="danger"
      component="h2"
      title={t("agentic.execution.cannotStartTitle")}
    >
      {blockers.map(({ plan, blocker }) => (
        <Content component="p" key={plan.id}>
          {t("agentic.execution.planBlocked", {
            plan: plan.name,
            reason: planRunBlockerReason(blocker, t),
          })}
        </Content>
      ))}
    </Alert>
  );
};
