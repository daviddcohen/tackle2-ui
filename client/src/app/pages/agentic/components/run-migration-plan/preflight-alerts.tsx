import * as React from "react";
import { useTranslation } from "react-i18next";
import { Alert, Content } from "@patternfly/react-core";

import { EntityRef, PlanRunBlocker } from "@app/agentic";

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

/** Plans Run would start that cannot run (a stage Agent without a Model). */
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
            reason: t("agentic.execution.preflightReason.noModel", {
              agent: blocker.agent.name,
            }),
          })}
        </Content>
      ))}
    </Alert>
  );
};
