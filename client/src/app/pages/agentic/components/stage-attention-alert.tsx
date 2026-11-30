import * as React from "react";
import { flushSync } from "react-dom";
import { useTranslation } from "react-i18next";
import {
  ActionList,
  ActionListGroup,
  ActionListItem,
  Alert,
  AlertActionLink,
  Button,
  ButtonVariant,
  Content,
  Stack,
  StackItem,
} from "@patternfly/react-core";
import flex from "@patternfly/react-styles/css/utilities/Flex/flex";

import {
  PlanRun,
  StageAttention,
  StageRun,
  getStageAttention,
} from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { ConfirmDialog } from "@app/components/ConfirmDialog";
import { LinkTarget } from "@app/hooks/useBreadcrumbs";
import { useLinkComponent } from "@app/hooks/useLinkComponent";

/** The first line of raw controller output: the alert is a summary, the stage page has the rest. */
const firstLine = (output?: string) =>
  output?.split("\n")[0].trim() || undefined;

/**
 * The stage page's approval body for the one application of its run, the
 * shown one of several, or all of several: [with a next stage, for the last
 * stage]. On a server without logs (no Logs tab) it asks to check the
 * commits only.
 */
const STAGE_APPROVE_BODY_KEYS = {
  withLogs: {
    one: [
      "agentic.stageAttention.approveBodyStage",
      "agentic.stageAttention.approveBodyStageLast",
    ],
    shown: [
      "agentic.stageAttention.approveBodyStageSeveral",
      "agentic.stageAttention.approveBodyStageSeveralLast",
    ],
    all: [
      "agentic.stageAttention.approveBodyStageAll",
      "agentic.stageAttention.approveBodyStageAllLast",
    ],
  },
  commitsOnly: {
    one: [
      "agentic.stageAttention.approveBodyStageCommits",
      "agentic.stageAttention.approveBodyStageCommitsLast",
    ],
    shown: [
      "agentic.stageAttention.approveBodyStageCommitsSeveral",
      "agentic.stageAttention.approveBodyStageCommitsSeveralLast",
    ],
    all: [
      "agentic.stageAttention.approveBodyStageCommitsAll",
      "agentic.stageAttention.approveBodyStageCommitsAllLast",
    ],
  },
} as const;

/**
 * Where the alert sits, which sets the approval body: the plan run page, a
 * stage page (its own `stageRun`) or an application's Migration tab.
 */
export type StageAttentionSurface =
  | { surface: "run" | "application"; stageRun?: undefined }
  | { surface: "stage"; stageRun: StageRun };

export type StageAttentionAlertProps = StageAttentionSurface & {
  planRun: PlanRun;
  /** Link to a stage page ("Review stage"); the stage page never links to itself. */
  reviewStageTo?: (stageRun: StageRun) => LinkTarget;
  /**
   * The stage page: its Logs tab. A failed stage or one that needs approval
   * then links to it ("View logs") where other surfaces offer
   * "Review stage". Ignored on the other surfaces.
   */
  viewLogsTo?: LinkTarget;
  /**
   * The stage page: called when "View logs" is followed, so the page can
   * move focus to the log once it shows.
   */
  onViewLogs?: () => void;
  /**
   * Approves the stage awaiting approval. Pass it only with
   * `agenticWorkflowRunsCreateScopes`: without it the alert says "Waiting for
   * approval." and offers no decision. Errors are the caller's to report.
   */
  onApprove?: (stageRun: StageRun) => Promise<unknown> | void;
  /** Rejects the stage and fails the run: only where a reject API exists (application Migration tab). */
  onReject?: (stageRun: StageRun) => Promise<unknown> | void;
  /** A decision is being sent. */
  isDeciding?: boolean;
  /**
   * Called once a decision succeeded and its dialog closed: the alert and
   * its buttons are about to go, so the page moves focus to what changed
   * (the run status line).
   */
  onDecided?: () => void;
  /** Opens "Run migration plan" on a failure; undefined without the scope. */
  onRunMigrationPlan?: () => void;
  /**
   * The stage page of a run on several applications: the application whose
   * agent run failed or waits for the decision. The title names it ("{stage}
   * failed for {application}"); the decision stays the stage's.
   */
  applicationName?: string;
  /** Application tab: the failure as the application view reports it, instead of the stage output. */
  failureDetails?: { summary?: string; evidence?: string[] };
  /**
   * Application tab, failed variant: why the migration cannot run again yet
   * (the view's `preflightReason` when `preflight` is not ready). Adds "Before
   * it can run again: {reason}" before the next step.
   */
  restartBlockedReason?: string;
  /**
   * The plan run page, for a failure that names no stage: the slot that
   * otherwise holds "Review stage" reads "View plan run".
   * The run page itself passes nothing.
   */
  planRunTo?: LinkTarget;
  /**
   * Places the alert in the caller's layout (a page section, a stack item).
   * It is called only when there is something to show, so the caller renders
   * no empty wrapper.
   */
  wrapper?: (alert: React.ReactElement) => React.ReactElement;
};

/**
 * The one attention alert of a run, a stage or an application's migration:
 * the title names the stage, the body
 * says what happened and what to do, and the actions sit in one row inside
 * the alert. Approve and Reject always confirm first. Renders nothing when
 * `getStageAttention` finds nothing to show. A live region: polling that
 * brings the alert or changes it is announced.
 */
export const StageAttentionAlert: React.FC<StageAttentionAlertProps> = ({
  wrapper,
  ...props
}) => {
  const attention = getStageAttention(props.planRun, props.stageRun);
  if (attention == null) return null;
  const alert = <AttentionAlert attention={attention} {...props} />;
  return wrapper != null ? wrapper(alert) : alert;
};

const AttentionAlert: React.FC<
  Omit<StageAttentionAlertProps, "wrapper" | "stageRun"> & {
    attention: StageAttention;
  }
> = ({
  attention,
  surface,
  planRun,
  reviewStageTo,
  viewLogsTo,
  onViewLogs,
  onApprove,
  onReject,
  isDeciding = false,
  onDecided,
  onRunMigrationPlan,
  failureDetails,
  restartBlockedReason,
  planRunTo,
  applicationName,
}) => {
  const { t } = useTranslation();
  const [decision, setDecision] = React.useState<"approve" | "reject">();
  // A new key after a decision unmounts the dialog at once.
  const [dialogKey, setDialogKey] = React.useState(0);
  const stage = attention.kind === "pending" ? undefined : attention.stageRun;
  // One link slot: Review stage (View logs on the stage page itself), or
  // View plan run when no stage is named.
  const reviewTo =
    stage != null
      ? surface !== "stage"
        ? reviewStageTo?.(stage)
        : viewLogsTo
      : attention.kind === "failed"
        ? planRunTo
        : undefined;
  const reviewLink = useLinkComponent(reviewTo);

  if (attention.kind === "pending") {
    return (
      <Alert
        variant="info"
        isInline
        isPlain
        isLiveRegion
        component="h2"
        title={t(attention.key, attention.values)}
      />
    );
  }

  const reviewLabel =
    stage == null
      ? t("agentic.stageAttention.viewPlanRun")
      : surface === "stage"
        ? t("agentic.stageAttention.viewLogs")
        : t("agentic.stageAttention.reviewStage");
  const onReview =
    surface === "stage" && stage != null ? onViewLogs : undefined;
  const reviewButton = reviewLink != null && (
    <Button variant="link" component={reviewLink} onClick={onReview}>
      {reviewLabel}
    </Button>
  );
  const reviewActionLink = reviewLink != null && (
    <AlertActionLink component={reviewLink} onClick={onReview}>
      {reviewLabel}
    </AlertActionLink>
  );
  const actionRow = (buttons: React.ReactNode[]) => (
    <ActionList>
      {/* Wraps at narrow widths rather than overflow the alert. */}
      <ActionListGroup className={flex.flexWrap}>
        {buttons.filter(Boolean).map((button, index) => (
          <ActionListItem key={index}>{button}</ActionListItem>
        ))}
      </ActionListGroup>
    </ActionList>
  );

  if (attention.kind === "failed") {
    const hasFailureDetails =
      !!failureDetails?.summary || !!failureDetails?.evidence?.length;
    // Paragraph 1 is omitted when there is nothing to say.
    const details =
      failureDetails != null
        ? hasFailureDetails && (
            <>
              {failureDetails.summary && (
                <Content component="p">{failureDetails.summary}</Content>
              )}
              {failureDetails.evidence?.length ? (
                <Content component="ul">
                  {failureDetails.evidence.map((evidence) => (
                    <Content component="li" key={evidence}>
                      {evidence}
                    </Content>
                  ))}
                </Content>
              ) : null}
            </>
          )
        : firstLine(stage?.output) && (
            <Content component="p">{firstLine(stage?.output)}</Content>
          );
    return (
      <Alert
        variant="danger"
        isInline
        isLiveRegion
        component="h2"
        title={
          stage == null
            ? t("agentic.stageAttention.runFailedTitle")
            : applicationName != null
              ? t("agentic.stageAttention.failedForApplication", {
                  stage: stage.name,
                  application: applicationName,
                })
              : t("agentic.stageAttention.failedTitle", { stage: stage.name })
        }
        actionLinks={onRunMigrationPlan == null ? reviewActionLink : undefined}
      >
        <Stack hasGutter>
          {details && <StackItem>{details}</StackItem>}
          {restartBlockedReason && (
            <StackItem>
              <Content component="p">
                {t("agentic.stageAttention.restartBlocked", {
                  reason: restartBlockedReason,
                })}
              </Content>
            </StackItem>
          )}
          <StackItem>
            <Content component="p">
              {t("agentic.stageAttention.failedNextStep")}
            </Content>
          </StackItem>
          {onRunMigrationPlan != null && (
            <StackItem>
              {actionRow([
                <Button
                  key="run"
                  variant={ButtonVariant.primary}
                  onClick={onRunMigrationPlan}
                >
                  {t("agentic.stageAttention.runMigrationPlan")}
                </Button>,
                reviewButton,
              ])}
            </StackItem>
          )}
        </Stack>
      </Alert>
    );
  }

  // Approval.
  const approvalStage = attention.stageRun;
  const next = attention.next;
  const values = {
    agent: approvalStage.agent.name,
    stage: approvalStage.name,
    next: next?.name,
    run: planRun.name,
    count: planRun.applications.length,
  };
  // Approving moves every application of the run on; in a run on several
  // the stage page's body says so, and whose output this page shows.
  const [stageNextKey, stageLastKey] =
    STAGE_APPROVE_BODY_KEYS[
      capabilities.agentRunLogs ? "withLogs" : "commitsOnly"
    ][
      planRun.applications.length > 1
        ? applicationName != null
          ? "shown"
          : "all"
        : "one"
    ];
  const approveBody = {
    run: next
      ? t("agentic.stageAttention.approveBodyRun", values)
      : t("agentic.stageAttention.approveBodyRunLast", values),
    stage: t(next ? stageNextKey : stageLastKey, {
      ...values,
      application: applicationName,
    }),
    application: next
      ? t("agentic.stageAttention.decisionBody", values)
      : t("agentic.stageAttention.decisionBodyLast", values),
  };
  const body =
    onApprove == null
      ? t("agentic.stageAttention.waitingBody", values)
      : approveBody[surface];
  const scope = t("agentic.stageAttention.decisionScope", values);
  const confirm = async () => {
    const decide = decision === "reject" ? onReject : onApprove;
    let isDecided = false;
    try {
      await decide?.(approvalStage);
      isDecided = true;
    } catch {
      // The caller reports a failed decision; the dialog only closes.
    }
    // The dialog closes first, returning focus to the button that opened
    // it; after a decision the page then moves focus on. A decided dialog
    // unmounts at once rather than after its close animation, so that
    // return cannot land after the page has moved focus.
    flushSync(() => {
      setDecision(undefined);
      if (isDecided) setDialogKey((key) => key + 1);
    });
    if (isDecided) onDecided?.();
  };

  return (
    <>
      <Alert
        variant="warning"
        isInline
        isLiveRegion
        component="h2"
        title={
          applicationName != null
            ? t("agentic.stageAttention.approvalTitleForApplication", {
                stage: approvalStage.name,
                application: applicationName,
              })
            : t("agentic.stageAttention.approvalTitle", {
                stage: approvalStage.name,
              })
        }
        actionLinks={onApprove == null ? reviewActionLink : undefined}
      >
        <Stack hasGutter>
          <StackItem>{body}</StackItem>
          {onApprove != null && (
            <StackItem>
              {actionRow([
                <Button
                  key="approve"
                  variant={ButtonVariant.primary}
                  isLoading={isDeciding && decision !== "reject"}
                  isDisabled={isDeciding}
                  onClick={() => setDecision("approve")}
                >
                  {t("agentic.stageAttention.approve")}
                </Button>,
                onReject != null && (
                  <Button
                    key="reject"
                    variant={ButtonVariant.secondary}
                    isDisabled={isDeciding}
                    onClick={() => setDecision("reject")}
                  >
                    {t("agentic.stageAttention.reject")}
                  </Button>
                ),
                reviewButton,
              ])}
            </StackItem>
          )}
        </Stack>
      </Alert>
      <ConfirmDialog
        key={dialogKey}
        isOpen={decision != null}
        title={
          decision === "reject"
            ? t("agentic.stageAttention.confirmRejectTitle")
            : t("agentic.stageAttention.confirmApproveTitle")
        }
        titleIconVariant={decision === "reject" ? "warning" : undefined}
        message={
          decision === "reject"
            ? [
                t("agentic.stageAttention.confirmRejectBody", values),
                scope,
                t("agentic.stageAttention.cannotBeUndone"),
              ].join(" ")
            : [
                t(
                  next
                    ? "agentic.stageAttention.confirmApproveBody"
                    : "agentic.stageAttention.confirmApproveBodyLast",
                  values
                ),
                scope,
              ].join(" ")
        }
        confirmBtnLabel={
          decision === "reject"
            ? t("agentic.stageAttention.reject")
            : t("agentic.stageAttention.approve")
        }
        confirmBtnVariant={
          decision === "reject" ? ButtonVariant.danger : ButtonVariant.primary
        }
        cancelBtnLabel={t("actions.cancel")}
        inProgress={isDeciding}
        onCancel={() => setDecision(undefined)}
        onClose={() => setDecision(undefined)}
        onConfirm={confirm}
      />
    </>
  );
};
