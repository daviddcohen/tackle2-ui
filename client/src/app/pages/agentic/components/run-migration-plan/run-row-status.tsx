import * as React from "react";
import { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { Label, Popover } from "@patternfly/react-core";
import {
  CheckCircleIcon,
  ExclamationCircleIcon,
  InProgressIcon,
} from "@patternfly/react-icons";

import {
  StatusPresentation,
  statusPresentation,
} from "@app/pages/agentic/components/agentic-status";

import { inRunDialog } from "./run-dialog-elements";
import { RunRow, RunRowDisplay, runRowDisplay } from "./run-rows";

/** How each row status reads: as in the inventory where it has the term. */
export const runRowPresentation = (
  display: RunRowDisplay,
  isPlanPerRow: boolean
): StatusPresentation => {
  const { migration } = statusPresentation;
  switch (display) {
    case "notStarted":
      return {
        labelKey: "terms.notStarted",
        status: "danger",
        icon: ExclamationCircleIcon,
      };
    case "reviewRequired":
      return migration.reviewRequired;
    case "migrated":
      return {
        labelKey: isPlanPerRow
          ? "agentic.runWizard.statusMigratedOwn"
          : "agentic.runWizard.statusMigrated",
        status: "success",
        icon: CheckCircleIcon,
      };
    case "inProgress":
      return {
        labelKey: "agentic.execution.startDialog.statusInProgress",
        status: "info",
        icon: InProgressIcon,
      };
    case "notConfigured":
      return migration.notConfigured;
    case "blocked":
      return migration.preflightBlocked;
  }
};

/** Why a row has its status, when there is more to say than the term. */
export const runRowReason = (row: RunRow, t: TFunction): string | undefined => {
  switch (runRowDisplay(row)) {
    case "notStarted":
      return row.notStartedReason;
    case "reviewRequired":
      return row.reviewReason;
    case "inProgress": {
      // A status this UI does not know (a newer Hub) shows as its own word.
      const status = row.inProgressStatus ?? "Running";
      const known: StatusPresentation | undefined =
        statusPresentation.run[status];
      return t("agentic.runWizard.inProgressReason", {
        run: row.inProgressRun,
        status: known != null ? t(known.labelKey) : status,
      });
    }
    case "notConfigured":
    case "blocked":
      return row.reason;
    default:
      return undefined;
  }
};

/** Why the application of a row cannot run. */
export const cannotRunReason = (row: RunRow, t: TFunction) =>
  // The row's reason names the run in progress and says what a new one does.
  runRowDisplay(row) === "inProgress"
    ? t("agentic.execution.startDialog.statusInProgress")
    : (runRowReason(row, t) ??
      t(statusPresentation.migration.preflightBlocked.labelKey));

/**
 * What there is to know about a row, as a label beside its name. Where there is
 * a reason, the label opens it, or says it (`isReasonLabel`).
 */
export const RunRowLabel: React.FC<{
  row: RunRow;
  isPlanPerRow: boolean;
}> = ({ row, isPlanPerRow }) => {
  const { t } = useTranslation();
  const display = runRowDisplay(row);
  if (display == null) return null;
  const {
    labelKey,
    status,
    icon: StatusIcon,
  } = runRowPresentation(display, isPlanPerRow);
  const labelReason =
    display === "blocked" && row.isReasonLabel ? row.reason : undefined;
  const reason = labelReason == null ? runRowReason(row, t) : undefined;
  const label = (
    <Label
      isCompact
      variant="outline"
      status={status}
      icon={<StatusIcon />}
      // With onClick it is a button, which the keyboard reaches.
      onClick={reason ? () => {} : undefined}
    >
      {labelReason ?? t(labelKey)}
    </Label>
  );
  return reason ? (
    <Popover
      aria-label={t("agentic.runWizard.statusOf", { application: row.name })}
      bodyContent={reason}
      appendTo={inRunDialog}
    >
      {label}
    </Popover>
  ) : (
    label
  );
};
