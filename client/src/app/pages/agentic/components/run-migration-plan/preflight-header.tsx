import * as React from "react";
import { useTranslation } from "react-i18next";
import { ModalHeader } from "@patternfly/react-core";

import { PreflightFixedPlan } from "@app/agentic";
import { Ref } from "@app/api/models";

export const PREFLIGHT_TITLE_ID = "run-migration-plan-title";

/**
 * The Run migration plan dialog's title, and what it runs: the selected
 * applications, or the plan (and target profile) it was opened from.
 */
export const PreflightHeader: React.FC<{
  applications: Ref[];
  fixedPlan?: PreflightFixedPlan;
}> = ({ applications, fixedPlan }) => {
  const { t } = useTranslation();
  return (
    <ModalHeader
      labelId={PREFLIGHT_TITLE_ID}
      title={t("agentic.execution.startMigration")}
      description={
        fixedPlan == null
          ? t("agentic.execution.preflightDescription", {
              count: applications.length,
              name: applications[0]?.name,
            })
          : t(
              fixedPlan.targetProfile != null
                ? "agentic.execution.preflightDescriptionPlanProfile"
                : "agentic.execution.preflightDescriptionPlan",
              { plan: fixedPlan.name, profile: fixedPlan.targetProfile }
            )
      }
    />
  );
};
