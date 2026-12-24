import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, generatePath } from "react-router";
import { Stack, StackItem } from "@patternfly/react-core";

import { DevPaths } from "@app/Paths";
import { ConfigurationCheck, MigrationPlan } from "@app/agentic";

import { NotReadyTerm } from "../../components/not-ready-marker";

export const PlanNameCell: React.FC<{
  plan: MigrationPlan;
  issues: ConfigurationCheck[];
}> = ({ plan, issues }) => {
  const { t } = useTranslation();
  const details = issues.map((check) => t(check.detailKey, check.detailValues));
  return (
    <>
      <Link
        to={generatePath(DevPaths.migrationPlanDetails, { planId: plan.id })}
      >
        {plan.name}
      </Link>
      {details.length > 0 && (
        <NotReadyTerm
          reason={
            details.length === 1 ? (
              details[0]
            ) : (
              <Stack>
                {details.map((detail) => (
                  <StackItem key={detail}>{detail}</StackItem>
                ))}
              </Stack>
            )
          }
        />
      )}
    </>
  );
};
