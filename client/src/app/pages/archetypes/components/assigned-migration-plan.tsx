import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, generatePath } from "react-router";
import { Skeleton } from "@patternfly/react-core";

import { DevPaths } from "@app/Paths";
import type { MigrationPlan } from "@app/agentic";
import { EmptyTextMessage } from "@app/components/EmptyTextMessage";

export interface AssignedMigrationPlanProps {
  plan: MigrationPlan | undefined;
  isLoading?: boolean;
  isError: boolean;
}

export const AssignedMigrationPlan: React.FC<AssignedMigrationPlanProps> = ({
  plan,
  isLoading,
  isError,
}) => {
  const { t } = useTranslation();
  if (isLoading) return <Skeleton screenreaderText={t("terms.loading")} />;
  if (isError)
    return <EmptyTextMessage message={t("agentic.common.unavailable")} />;
  if (!plan) return <EmptyTextMessage message={t("terms.notAssigned")} />;
  return (
    <Link to={generatePath(DevPaths.migrationPlanDetails, { planId: plan.id })}>
      {plan.name}
    </Link>
  );
};
