import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, generatePath } from "react-router-dom";
import { Skeleton } from "@patternfly/react-core";

import { DevPaths } from "@app/Paths";
import type { MigrationPlan } from "@app/agentic";
import { EmptyTextMessage } from "@app/components/EmptyTextMessage";
import { LinkTarget } from "@app/hooks/useBreadcrumbs";

export interface AssignedMigrationPlanProps {
  plan: MigrationPlan | undefined;
  /** The plans query has not answered yet: never read that as "Not assigned". */
  isLoading?: boolean;
  isError: boolean;
  /** The server does not record which plan a target profile uses. */
  isUnavailable?: boolean;
  linkTo: (pathname: string) => LinkTarget;
}

/** The migration plan assigned to a target profile, as a table cell. */
export const AssignedMigrationPlan: React.FC<AssignedMigrationPlanProps> = ({
  plan,
  isLoading,
  isError,
  isUnavailable,
  linkTo,
}) => {
  const { t } = useTranslation();
  if (isLoading) return <Skeleton screenreaderText={t("terms.loading")} />;
  if (isError || isUnavailable)
    return <EmptyTextMessage message={t("agentic.common.unavailable")} />;
  if (!plan) return <EmptyTextMessage message={t("terms.notAssigned")} />;
  return (
    <Link
      {...linkTo(
        generatePath(DevPaths.migrationPlanDetails, { planId: plan.id })
      )}
    >
      {plan.name}
    </Link>
  );
};
