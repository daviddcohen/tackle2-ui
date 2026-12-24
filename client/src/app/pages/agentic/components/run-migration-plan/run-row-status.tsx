import * as React from "react";
import { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { Button, Icon, Popover } from "@patternfly/react-core";
import {
  CheckCircleIcon,
  ExclamationCircleIcon,
  InProgressIcon,
} from "@patternfly/react-icons";
import textStyles from "@patternfly/react-styles/css/utilities/Text/text";

import { IconWithLabel } from "@app/components/Icons/IconWithLabel";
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
    default:
      return migration.preflightReady;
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

/** A row's status on one line; where there is a reason, the term opens it. */
export const RunRowStatus: React.FC<{
  row: RunRow;
  isPlanPerRow: boolean;
}> = ({ row, isPlanPerRow }) => {
  const { t } = useTranslation();
  const shown = runRowPresentation(runRowDisplay(row), isPlanPerRow);
  const StatusIcon = shown.icon;
  const term = t(shown.labelKey);
  const reason = runRowReason(row, t);
  return (
    <IconWithLabel
      icon={
        <Icon status={shown.status}>
          <StatusIcon />
        </Icon>
      }
      label={
        reason != null && reason !== "" ? (
          <Popover
            aria-label={t("agentic.runWizard.statusOf", {
              application: row.name,
            })}
            bodyContent={reason}
            appendTo={inRunDialog}
          >
            {/* An inline link wraps by default: the term stays on its
                row's one line, as a plain term does. */}
            <Button variant="link" isInline className={textStyles.textNowrap}>
              {term}
            </Button>
          </Popover>
        ) : (
          term
        )
      }
    />
  );
};
