import * as React from "react";
import { useTranslation } from "react-i18next";
import { Skeleton, Truncate } from "@patternfly/react-core";

import {
  ApplicationMigrationDisplayStatus,
  ApplicationMigrationView,
  getMigrationDisplayStatus,
} from "@app/agentic";
import { EmptyTextMessage } from "@app/components/EmptyTextMessage";
import { MigrationStatus } from "@app/pages/agentic/components/agentic-status";
import {
  MIGRATION_TAB_SEARCH,
  applicationDetailsPath,
} from "@app/pages/applications/paths";

const IN_RUN: ApplicationMigrationDisplayStatus[] = [
  "pending",
  "running",
  "actionRequired",
];
const BEFORE_START: ApplicationMigrationDisplayStatus[] = [
  "preflightBlocked",
  "reviewRequired",
];

interface ColumnAgenticMigrationProps {
  /** Undefined while the migrations load or when they could not be read. */
  migration?: ApplicationMigrationView;
  isLoading: boolean;
  applicationId: number;
}

export const ColumnAgenticMigration: React.FC<ColumnAgenticMigrationProps> = ({
  migration,
  isLoading,
  applicationId,
}) => {
  const { t } = useTranslation();

  if (!migration) {
    return isLoading ? (
      <Skeleton screenreaderText={t("terms.loading")} />
    ) : (
      <EmptyTextMessage message={t("agentic.common.unavailable")} />
    );
  }

  const status = getMigrationDisplayStatus(migration);
  // Show the plan of the run itself: the target profile may name another plan by
  // now.
  let supportingText: string | undefined;
  let runReason: string | undefined;
  if (IN_RUN.includes(status)) {
    runReason = migration.heldReason ?? migration.waitingReason;
    const runPlan = migration.planRunPlan;
    const runDetail =
      migration.heldReason != null
        ? t("agentic.execution.onHold")
        : migration.waitingReason != null
          ? t("agentic.execution.waitingToStart")
          : migration.currentStage;
    supportingText =
      runPlan != null && runDetail
        ? t("agentic.execution.planStage", {
            plan: runPlan.name,
            stage: runDetail,
          })
        : (runPlan?.name ?? runDetail);
  }

  return (
    <MigrationStatus
      status={status}
      reason={
        BEFORE_START.includes(status) ? migration.preflightReason : runReason
      }
      to={`${applicationDetailsPath(applicationId)}${MIGRATION_TAB_SEARCH}`}
      supportingText={
        supportingText ? <Truncate content={supportingText} /> : undefined
      }
    />
  );
};
