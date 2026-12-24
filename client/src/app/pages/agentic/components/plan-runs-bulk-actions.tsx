import * as React from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import {
  ButtonVariant,
  Divider,
  DropdownItem,
  ToolbarGroup,
  ToolbarItem,
} from "@patternfly/react-core";

import { PlanRun, isAwaitingDecision, isTerminalRunPhase } from "@app/agentic";
import { Ref } from "@app/api/models";
import { PlanRunDecision, reasonOf } from "@app/api/rest/agentic";
import {
  ConfirmDialog,
  ConfirmDialogProps,
} from "@app/components/ConfirmDialog";
import { KebabDropdown } from "@app/components/KebabDropdown";
import { useNotifications } from "@app/components/NotificationsContext";
import { disabledActionProps } from "@app/components/action-props";
import i18n from "@app/i18n";
import {
  useCancelPlanRunsMutation,
  useDecidePlanRunsMutation,
  useDeletePlanRunsMutation,
} from "@app/queries/agentic";
import { useFetchApplications } from "@app/queries/applications";

import { PlanRunRow, isNeverStarted, isNotStarted } from "./plan-run-rows";
import {
  RunMigrationPlanOpenOptions,
  runAgainOptions,
} from "./run-migration-plan/run-migration-plan-dialog";

interface FailedRun {
  run: PlanRun;
  reason: string;
}

const MAX_NAMED_FAILURES = 3;

type BulkAction = "approve" | "reject" | "cancel" | "delete";

interface ConfirmedAction {
  runs: PlanRun[];
  send: (
    names: string[]
  ) => Promise<{ failed: { name: string; reason: string }[] }>;
  report: { none: string; done: string; notDone: string };
  dialog: Pick<
    ConfirmDialogProps,
    | "title"
    | "titleIconVariant"
    | "message"
    | "confirmBtnLabel"
    | "confirmBtnVariant"
    | "cancelBtnLabel"
  >;
}

const hasEnded = (run: PlanRun) => isTerminalRunPhase(run.status);

const failureList = (t: TFunction, failed: FailedRun[]) => {
  const named = failed.slice(0, MAX_NAMED_FAILURES).map(({ run, reason }) =>
    t("agentic.planRunsTable.runFailure", {
      application: run.application?.name ?? t("terms.none"),
      run: run.name,
      reason,
    })
  );
  if (failed.length > MAX_NAMED_FAILURES) {
    named.push(
      t("agentic.planRunsTable.more", {
        count: failed.length - MAX_NAMED_FAILURES,
      })
    );
  }
  return new Intl.ListFormat(i18n.language ?? "en", {
    type: "conjunction",
  }).format(named);
};

export interface PlanRunsBulkActionsProps {
  selected: PlanRunRow[];
  canDecide: boolean;
  canCancel: boolean;
  canDelete: boolean;
  /** Undefined without the scope to run plans. */
  openRunMigrationPlan?: (
    applications: Ref[],
    options?: RunMigrationPlanOpenOptions
  ) => void;
}

/** The table's bulk actions. Each acts only on the selected runs it fits. */
export const PlanRunsBulkActions: React.FC<PlanRunsBulkActionsProps> = ({
  selected,
  canDecide,
  canCancel,
  canDelete,
  openRunMigrationPlan,
}) => {
  const { t } = useTranslation();
  const { pushNotification } = useNotifications();
  const [action, setAction] = React.useState<BulkAction>();
  const [isSending, setIsSending] = React.useState(false);
  const { mutateAsync: decideRuns } = useDecidePlanRunsMutation();
  const { mutateAsync: cancelRuns } = useCancelPlanRunsMutation();
  const { mutateAsync: deleteRuns } = useDeletePlanRunsMutation();

  const runs = selected.map(({ run }) => run);
  const waiting = selected.flatMap(({ run, currentStage }) =>
    isAwaitingDecision(run.status) && currentStage != null
      ? [{ run, stageId: currentStage.stageRun.stageId }]
      : []
  );
  const ended = runs.filter(hasEnded);
  const inProgress = runs.filter((run) => !hasEnded(run));
  // Where runs can be canceled, a started run is canceled before it is deleted.
  const deletable = canCancel
    ? runs.filter((run) => hasEnded(run) || isNotStarted(run))
    : runs;

  // A run whose application was deleted cannot run again. While the
  // applications load or cannot be read, every named application counts.
  const { data: inventory, isSuccess } = useFetchApplications(
    false,
    openRunMigrationPlan != null && ended.length > 0
  );
  const existing = isSuccess ? new Set(inventory.map(({ id }) => id)) : null;
  const runnable = ended.filter(
    ({ application }) =>
      application != null && (existing?.has(application.id) ?? true)
  );
  const runAgain = () => {
    const applications = new Map(
      runnable.flatMap(({ application }) =>
        application != null ? [[application.id, application] as const] : []
      )
    );
    openRunMigrationPlan?.(
      [...applications.values()],
      runAgainOptions(runnable)
    );
  };

  const decide = (decision: PlanRunDecision) => () =>
    decideRuns({
      runs: waiting.map(({ run, stageId }) => ({ name: run.name, stageId })),
      decision,
    });
  // A run that never started pushed no commits, so its confirmation does not
  // mention them.
  const cancelsOnlyNotStarted = inProgress.every(isNeverStarted);
  const deletesOnlyNotStarted = deletable.every(isNeverStarted);

  const actions: Record<BulkAction, ConfirmedAction> = {
    approve: {
      runs: waiting.map(({ run }) => run),
      send: decide("approve"),
      report: {
        none: "agentic.planRunsTable.noneApproved",
        done: "agentic.planRunsTable.approved",
        notDone: "agentic.planRunsTable.notApproved",
      },
      dialog: {
        title: t("agentic.planRunsTable.approveTitle", {
          count: waiting.length,
        }),
        message: null,
        confirmBtnLabel: t("agentic.planRunsTable.approve"),
        confirmBtnVariant: ButtonVariant.primary,
        cancelBtnLabel: t("actions.cancel"),
      },
    },
    reject: {
      runs: waiting.map(({ run }) => run),
      send: decide("reject"),
      report: {
        none: "agentic.planRunsTable.noneRejected",
        done: "agentic.planRunsTable.rejected",
        notDone: "agentic.planRunsTable.notRejected",
      },
      dialog: {
        title: t("agentic.planRunsTable.rejectTitle", {
          count: waiting.length,
        }),
        titleIconVariant: "warning",
        message: t("agentic.stageAttention.cannotBeUndone"),
        confirmBtnLabel: t("agentic.planRunsTable.reject"),
        confirmBtnVariant: ButtonVariant.danger,
        cancelBtnLabel: t("actions.cancel"),
      },
    },
    cancel: {
      runs: inProgress,
      send: cancelRuns,
      report: {
        none: "agentic.planRunsTable.noneCanceled",
        done: "agentic.planRunsTable.canceled",
        notDone: "agentic.planRunsTable.notCanceled",
      },
      dialog: {
        title: t("agentic.planRunsTable.cancelTitle", {
          count: inProgress.length,
        }),
        titleIconVariant: "warning",
        message: cancelsOnlyNotStarted ? null : t("agentic.planRun.cancelBody"),
        confirmBtnLabel: t("agentic.planRunsTable.cancelConfirm", {
          count: inProgress.length,
        }),
        confirmBtnVariant: ButtonVariant.danger,
        cancelBtnLabel: cancelsOnlyNotStarted
          ? t("agentic.planRunsTable.cancelKeepNotStarted", {
              count: inProgress.length,
            })
          : t("agentic.planRunsTable.cancelKeep"),
      },
    },
    delete: {
      runs: deletable,
      send: deleteRuns,
      report: {
        none: "agentic.planRunsTable.noneDeleted",
        done: "agentic.planRunsTable.deleted",
        notDone: "agentic.planRunsTable.notDeleted",
      },
      dialog: {
        title: t("agentic.planRunsTable.deleteTitle", {
          count: deletable.length,
        }),
        titleIconVariant: "warning",
        message: (
          <>
            {!deletable.every(hasEnded) &&
              `${t("agentic.planRunsTable.deleteStops", { count: deletable.length })} `}
            {deletesOnlyNotStarted
              ? t("agentic.stageAttention.cannotBeUndone")
              : t("agentic.planRun.deleteBody")}
          </>
        ),
        confirmBtnLabel: t("actions.delete"),
        confirmBtnVariant: ButtonVariant.danger,
        cancelBtnLabel: t("actions.cancel"),
      },
    },
  };
  const chosen = action && actions[action];

  // The selection stays, so that a failed run can be tried again.
  const confirm = async ({ runs, send, report }: ConfirmedAction) => {
    setIsSending(true);
    let failed: FailedRun[];
    try {
      const result = await send(runs.map(({ name }) => name));
      failed = result.failed.flatMap(({ name, reason }) => {
        const run = runs.find((sent) => sent.name === name);
        return run != null ? [{ run, reason }] : [];
      });
    } catch (error) {
      const reason = reasonOf(error, t);
      failed = runs.map((run) => ({ run, reason }));
    }
    const doneCount = runs.length - failed.length;
    pushNotification({
      title:
        doneCount === 0 ? t(report.none) : t(report.done, { count: doneCount }),
      variant:
        failed.length === 0
          ? "success"
          : doneCount === 0
            ? "danger"
            : "warning",
      message:
        failed.length > 0
          ? t(report.notDone, { runs: failureList(t, failed) })
          : undefined,
    });
    setIsSending(false);
    setAction(undefined);
  };

  if (!canDecide && !canCancel && !canDelete && openRunMigrationPlan == null) {
    return null;
  }

  return (
    <ToolbarGroup variant="action-group-plain">
      <ToolbarItem>
        <KebabDropdown
          ariaLabel={t("agentic.planRunsTable.actions")}
          dropdownItems={[
            canDecide && (
              <React.Fragment key="decide">
                <DropdownItem
                  isDisabled={waiting.length === 0}
                  onClick={() => setAction("approve")}
                >
                  {t("agentic.planRunsTable.approve")}
                </DropdownItem>
                <DropdownItem
                  isDisabled={waiting.length === 0}
                  onClick={() => setAction("reject")}
                >
                  {t("agentic.planRunsTable.reject")}
                </DropdownItem>
                <Divider component="li" />
              </React.Fragment>
            ),
            openRunMigrationPlan != null && (
              <DropdownItem
                key="run-again"
                isDisabled={ended.length === 0}
                {...disabledActionProps(
                  ended.length > 0 && runnable.length === 0
                    ? t("message.applicationNotFound")
                    : undefined
                )}
                onClick={runAgain}
              >
                {t("actions.runAgain")}
              </DropdownItem>
            ),
            canCancel && (
              <DropdownItem
                key="cancel"
                isDisabled={inProgress.length === 0}
                onClick={() => setAction("cancel")}
              >
                {t("agentic.planRun.cancel")}
              </DropdownItem>
            ),
            canDelete && (
              <DropdownItem
                key="delete"
                isDanger={deletable.length > 0}
                isDisabled={deletable.length === 0}
                onClick={() => setAction("delete")}
              >
                {t("actions.delete")}
              </DropdownItem>
            ),
          ]}
        />
      </ToolbarItem>
      {chosen && (
        <ConfirmDialog
          isOpen
          {...chosen.dialog}
          // The runs can end or be decided elsewhere while the dialog is open.
          inProgress={isSending || chosen.runs.length === 0}
          onClose={() => setAction(undefined)}
          onCancel={() => setAction(undefined)}
          onConfirm={() => void confirm(chosen)}
        />
      )}
    </ToolbarGroup>
  );
};
