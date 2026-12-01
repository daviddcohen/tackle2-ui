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
  HubRef,
  PlanRun,
  StageAttention,
  StageRun,
  getOrderedStageRuns,
  getStageAttention,
} from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { useHasSomeScopes } from "@app/auth";
import { ConfirmDialog } from "@app/components/ConfirmDialog";
import { LinkTarget } from "@app/hooks/useBreadcrumbs";
import { useLinkComponent } from "@app/hooks/useLinkComponent";
import { LiveSessionProblem } from "@app/queries/agentic";
import { agenticAcpScopes } from "@app/scopes";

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
 * The stage page's notice while it cannot approve the agent's live requests:
 * the live session is lost, or the agent's requests are denied after one
 * went unanswered. Reconnect attaches again.
 */
export interface LiveSessionNotice {
  problem: LiveSessionProblem;
  /**
   * In a run on several applications, the one application whose session
   * has the problem; undefined when it is more than one.
   */
  applicationName?: string;
  /**
   * In a run on several applications, how many applications' sessions
   * have the problem: the notice speaks of them all when more than one.
   */
  applicationCount?: number;
  /** A reconnect is under way. */
  isReconnecting: boolean;
  /** Attaches again: the harness offers the agent's requests to this page. */
  onReconnect: () => void;
}

/** The stage's other live requests, which wait while one shows. */
export interface WaitingLiveRequests {
  count: number;
  /** In a run on several applications, the applications whose agents ask them. */
  applicationNames?: string[];
  /** Shows the next request in place of the shown one. */
  onShowNext: () => void;
}

/**
 * Where the alert sits, which sets the approval body: the plan run page, a
 * stage page (its own `stageRun`) or an application's Migration tab.
 */
export type StageAttentionSurface =
  | {
      surface: "run" | "application";
      stageRun?: undefined;
      permissionRequest?: undefined;
    }
  | {
      surface: "stage";
      stageRun: StageRun;
      /**
       * A live permission request of one of the stage's agent runs: the
       * agent asks to go on with one action (`title`) while the stage runs.
       * The alert is the stage's approval, and `onApprove` answers the
       * request. `id` names the request among every agent run's requests;
       * `waiting` counts the others, and moves to the next.
       */
      permissionRequest?: {
        id: string;
        title?: string;
        waiting?: WaitingLiveRequests;
      };
    };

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
   * Approves the stage awaiting approval, or the live `permissionRequest`:
   * then `requestId` is the id of the request the confirm was opened for.
   * Pass it only with `agenticWorkflowRunsCreateScopes` (a live request:
   * `agenticAcpScopes`): without it the alert says "Waiting for approval."
   * and offers no decision. Errors are the caller's to report.
   */
  onApprove?: (
    stageRun: StageRun,
    requestId?: string
  ) => Promise<unknown> | void;
  /** Rejects the stage and fails the run: only where a reject API exists (application Migration tab). */
  onReject?: (stageRun: StageRun) => Promise<unknown> | void;
  /** A decision is being sent. */
  isDeciding?: boolean;
  /**
   * Called once a decision succeeded and its dialog closed: the alert and
   * its buttons are about to go, so the page moves focus to what changed
   * (the run status line). Also called when the alert goes on its own while
   * it or its dialog holds focus (a live request answered elsewhere).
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
  /**
   * A run on several applications that failed for more than one of them:
   * the application whose failure reason (the stage output) the alert
   * shows. The reason then names it ("{application}: {reason}").
   */
  failureApplicationName?: string;
  /**
   * The plan run page of a run on several applications whose stage failed
   * for more than one of them: their names. The title counts them and the
   * alert names them all, before the first one's reason.
   */
  failedApplicationNames?: string[];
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
   * The stage page, in a run on several applications: the attention worked
   * out for the shown application (`useStageAttention`), used instead of
   * the stage's own.
   */
  attention?: StageAttention;
  /**
   * The stage page, in a run on several applications, while the live
   * request is another application's than the shown one: "Show
   * {application}" selects that application. It takes the place of "View
   * logs", which would open the shown application's log.
   */
  showApplication?: { application: HubRef; onShow: () => void };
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
  attention: given,
  ...props
}) => {
  const attention: StageAttention | undefined =
    given ??
    (props.permissionRequest != null
      ? { kind: "approval", stageRun: props.stageRun }
      : getStageAttention(props.planRun, props.stageRun, {
          stageApproval: capabilities.stageApproval,
        }));
  if (attention == null) return null;
  const alert = <AttentionAlert attention={attention} {...props} />;
  return wrapper != null ? wrapper(alert) : alert;
};

/**
 * Hands focus on (`onLeave`) when an alert goes while it, or its dialog,
 * holds focus: the button focus would return to goes with it, and focus
 * would fall to the page body. Spread `focusProps` on the alert.
 */
const useFocusOnLeave = (onLeave?: () => void, isDialogOpen = false) => {
  const holdsFocus = React.useRef(false);
  const latest = React.useRef({ onLeave, isDialogOpen });
  React.useEffect(() => {
    latest.current = { onLeave, isDialogOpen };
  });
  // Before the alert leaves the document, while focus is still in it.
  React.useLayoutEffect(
    () => () => {
      if (!holdsFocus.current && !latest.current.isDialogOpen) return;
      setTimeout(() => {
        const active = document.activeElement;
        if (active == null || active === document.body) {
          latest.current.onLeave?.();
        }
      }, 0);
    },
    []
  );
  return {
    onFocus: () => {
      holdsFocus.current = true;
    },
    onBlur: (event: React.FocusEvent<HTMLDivElement>) => {
      if (!event.currentTarget.contains(event.relatedTarget)) {
        holdsFocus.current = false;
      }
    },
  };
};

const LIVE_NOTICE_KEYS: Record<
  LiveSessionProblem,
  {
    title: string;
    titleForApplication?: string;
    body: string;
    /** The body for several applications' sessions, with their `count`. */
    bodyForApplications?: string;
  }
> = {
  lost: {
    title: "agentic.stageAttention.liveLostTitle",
    titleForApplication: "agentic.stageAttention.liveLostTitleForApplication",
    body: "agentic.stageAttention.liveLostBody",
    bodyForApplications: "agentic.stageAttention.liveLostBodyForApplications",
  },
  denying: {
    title: "agentic.stageAttention.liveDenyingTitle",
    titleForApplication:
      "agentic.stageAttention.liveDenyingTitleForApplication",
    body: "agentic.stageAttention.liveDenyingBody",
    bodyForApplications:
      "agentic.stageAttention.liveDenyingBodyForApplications",
  },
  refused: {
    title: "agentic.stageAttention.liveRefusedTitle",
    body: "agentic.stageAttention.liveRefusedBody",
  },
};

/**
 * The stage page's notice while it cannot approve the agent's live requests,
 * in the attention area of Details and of the view tabs, with Reconnect
 * unless the Hub refused the session. In a run on several applications it
 * names the application when only one has the problem, and speaks of
 * their sessions when several have it. When it goes while it holds focus (the
 * reconnect attached), `onLeave` moves focus on, as `onDecided` does for the
 * decision alert.
 */
export const LiveSessionAlert: React.FC<{
  notice: LiveSessionNotice;
  onLeave?: () => void;
}> = ({ notice, onLeave }) => {
  const { t } = useTranslation();
  const focusProps = useFocusOnLeave(onLeave);
  const keys = LIVE_NOTICE_KEYS[notice.problem];
  return (
    <Alert
      variant="warning"
      isInline
      isLiveRegion
      component="h2"
      title={
        notice.applicationName != null && keys.titleForApplication != null
          ? t(keys.titleForApplication, {
              application: notice.applicationName,
            })
          : t(keys.title)
      }
      actionLinks={
        notice.problem !== "refused" && (
          <AlertActionLink
            isAriaDisabled={notice.isReconnecting}
            onClick={notice.onReconnect}
          >
            {notice.isReconnecting
              ? t("agentic.stageAttention.liveReconnecting")
              : t("agentic.stageAttention.liveReconnect")}
          </AlertActionLink>
        )
      }
      {...focusProps}
    >
      {(notice.applicationCount ?? 1) > 1 && keys.bodyForApplications != null
        ? t(keys.bodyForApplications, { count: notice.applicationCount })
        : t(keys.body)}
    </Alert>
  );
};

/**
 * The stage page's notice while an agent's question is held: the page never
 * answers questions, and the harness fails the agent's run when nobody
 * answers in time. In a run on several applications it names the
 * application when only one agent asks.
 */
export const LiveQuestionAlert: React.FC<{ applicationName?: string }> = ({
  applicationName,
}) => {
  const { t } = useTranslation();
  return (
    <Alert
      variant="warning"
      isInline
      isLiveRegion
      component="h2"
      title={
        applicationName != null
          ? t("agentic.stageAttention.liveQuestionTitleForApplication", {
              application: applicationName,
            })
          : t("agentic.stageAttention.liveQuestionTitle")
      }
    >
      {t("agentic.stageAttention.liveQuestionBody")}
    </Alert>
  );
};

/**
 * The stages of a run whose agent asks for approval before each action now
 * (they require approval and run), other than `exceptStageId`, with live
 * approvals and for a user who can attach to the live session. Only a stage
 * page attaches, and the agent's requests are denied while none is open.
 */
export const useLiveApprovalStages = (
  planRun: PlanRun | undefined,
  exceptStageId?: string
): StageRun[] => {
  const canAttach = useHasSomeScopes(agenticAcpScopes);
  if (!capabilities.liveApprovals || !canAttach || planRun == null) return [];
  return getOrderedStageRuns(planRun).filter(
    (stageRun) =>
      stageRun.requiresApproval &&
      stageRun.status === "Running" &&
      stageRun.stageId !== exceptStageId
  );
};

const LiveApprovalStageAlert: React.FC<{
  stageRun: StageRun;
  stageTo: LinkTarget;
}> = ({ stageRun, stageTo }) => {
  const { t } = useTranslation();
  const stageLink = useLinkComponent(stageTo);
  return (
    <Alert
      variant="info"
      isInline
      isLiveRegion
      component="h2"
      title={t("agentic.stageAttention.liveStageTitle", {
        stage: stageRun.name,
      })}
      actionLinks={
        stageLink != null && (
          <AlertActionLink component={stageLink}>
            {t("agentic.stageAttention.viewStage")}
          </AlertActionLink>
        )
      }
    >
      {t("agentic.stageAttention.liveStageBody")}
    </Alert>
  );
};

/**
 * Points to the pages of the stages that ask for approval now
 * (`useLiveApprovalStages`): one info alert each, with "View stage".
 */
export const LiveApprovalStagesAlert: React.FC<{
  stageRuns: StageRun[];
  stageTo: (stageRun: StageRun) => LinkTarget;
}> = ({ stageRuns, stageTo }) => (
  <Stack hasGutter>
    {stageRuns.map((stageRun) => (
      <StackItem key={stageRun.stageId}>
        <LiveApprovalStageAlert
          stageRun={stageRun}
          stageTo={stageTo(stageRun)}
        />
      </StackItem>
    ))}
  </Stack>
);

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
  failureApplicationName,
  failedApplicationNames,
  permissionRequest,
  showApplication,
}) => {
  const { t } = useTranslation();
  // The confirm is for the live request shown when it opened: once another
  // request shows, or none, it closes rather than answer one not seen.
  const [opened, setOpened] = React.useState<{
    decision: "approve" | "reject";
    requestId?: string;
  }>();
  const decision =
    opened != null && opened.requestId === permissionRequest?.id
      ? opened.decision
      : undefined;
  // Forget a confirm closed that way, so it cannot open again later.
  React.useEffect(() => {
    if (opened != null && decision == null) setOpened(undefined);
  }, [opened, decision]);
  const setDecision = (next?: "approve" | "reject") =>
    setOpened(
      next != null
        ? { decision: next, requestId: permissionRequest?.id }
        : undefined
    );
  // A new key after a decision unmounts the dialog at once.
  const [dialogKey, setDialogKey] = React.useState(0);
  const focusProps = useFocusOnLeave(onDecided, decision != null);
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
    const failedSeveral =
      failedApplicationNames != null && failedApplicationNames.length > 1;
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
            <Content component="p">
              {failureApplicationName != null
                ? t("agentic.stageAttention.failureReasonOf", {
                    application: failureApplicationName,
                    reason: firstLine(stage?.output),
                  })
                : firstLine(stage?.output)}
            </Content>
          );
    // Without a stage's reason, the run's own outcome (its plan or a
    // stage's agent run deleted, for example), which no change in the
    // application repositories fixes.
    const runReason =
      failureDetails == null && !details ? planRun.failureReason : undefined;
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
              : failedSeveral
                ? t("agentic.stageAttention.failedForApplications", {
                    stage: stage.name,
                    count: failedApplicationNames.length,
                  })
                : t("agentic.stageAttention.failedTitle", {
                    stage: stage.name,
                  })
        }
        actionLinks={onRunMigrationPlan == null ? reviewActionLink : undefined}
      >
        <Stack hasGutter>
          {failedSeveral && (
            <StackItem>
              <Content component="p">
                {t("agentic.stageAttention.failedApplications", {
                  applications: failedApplicationNames,
                })}
              </Content>
            </StackItem>
          )}
          {details && <StackItem>{details}</StackItem>}
          {runReason != null && (
            <StackItem>
              <Content component="p">{runReason}</Content>
            </StackItem>
          )}
          {restartBlockedReason && (
            <StackItem>
              <Content component="p">
                {t("agentic.stageAttention.restartBlocked", {
                  reason: restartBlockedReason,
                })}
              </Content>
            </StackItem>
          )}
          {runReason == null && (
            <StackItem>
              <Content component="p">
                {t("agentic.stageAttention.failedNextStep")}
              </Content>
            </StackItem>
          )}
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

  // Approval. Another application's live request offers that application
  // where the shown one's log would be.
  const showLabel =
    showApplication != null
      ? t("agentic.stageAttention.showApplication", {
          application: showApplication.application.name,
        })
      : undefined;
  const approvalLink =
    showApplication != null ? (
      <AlertActionLink onClick={showApplication.onShow}>
        {showLabel}
      </AlertActionLink>
    ) : (
      reviewActionLink
    );
  const approvalButton =
    showApplication != null ? (
      <Button variant="link" onClick={showApplication.onShow}>
        {showLabel}
      </Button>
    ) : (
      reviewButton
    );
  const approvalStage = attention.stageRun;
  const next = attention.next;
  // The application tab posts its decision to that application's own run,
  // which moves no other application of a run on several.
  const oneOfSeveral =
    surface === "application" && planRun.applications.length > 1;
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
    application: oneOfSeveral
      ? t(
          next
            ? "agentic.stageAttention.decisionBodyApplication"
            : "agentic.stageAttention.decisionBodyApplicationLast",
          values
        )
      : next
        ? t("agentic.stageAttention.decisionBody", values)
        : t("agentic.stageAttention.decisionBodyLast", values),
  };
  const body =
    permissionRequest != null
      ? permissionRequest.title
        ? t("agentic.stageAttention.liveBody", {
            agent: values.agent,
            action: permissionRequest.title,
          })
        : t("agentic.stageAttention.liveBodyNoAction", values)
      : onApprove == null
        ? t("agentic.stageAttention.waitingBody", values)
        : approveBody[surface];
  // The other live requests wait, each timed by its agent on its own.
  const waiting = permissionRequest?.waiting;
  const waitingText =
    waiting != null
      ? waiting.applicationNames != null
        ? t("agentic.stageAttention.liveWaitingApplications", {
            count: waiting.count,
            applications: waiting.applicationNames,
          })
        : t("agentic.stageAttention.liveWaiting", { count: waiting.count })
      : undefined;
  const scope = oneOfSeveral
    ? t("agentic.stageAttention.decisionScopeApplication", values)
    : t("agentic.stageAttention.decisionScope", values);
  // A live request is one action of one agent run: approving it moves no
  // stage, and no other application, on.
  const approveMessage =
    permissionRequest != null
      ? [
          t("agentic.stageAttention.confirmLiveBody", values),
          planRun.applications.length > 1 && applicationName != null
            ? t("agentic.stageAttention.liveScopeApplication", {
                application: applicationName,
              })
            : undefined,
        ]
      : [
          t(
            next
              ? "agentic.stageAttention.confirmApproveBody"
              : "agentic.stageAttention.confirmApproveBodyLast",
            values
          ),
          scope,
        ];
  const confirm = async () => {
    let isDecided = false;
    try {
      await (decision === "reject"
        ? onReject?.(approvalStage)
        : opened?.requestId != null
          ? onApprove?.(approvalStage, opened.requestId)
          : onApprove?.(approvalStage));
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
        actionLinks={onApprove == null ? approvalLink : undefined}
        {...focusProps}
      >
        <Stack hasGutter>
          <StackItem>{body}</StackItem>
          {waitingText != null && <StackItem>{waitingText}</StackItem>}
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
                approvalButton,
                waiting != null && (
                  <Button
                    key="next"
                    variant="link"
                    isDisabled={isDeciding}
                    onClick={waiting.onShowNext}
                  >
                    {t("agentic.stageAttention.showNextRequest")}
                  </Button>
                ),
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
                t(
                  oneOfSeveral
                    ? "agentic.stageAttention.confirmRejectBodyApplication"
                    : "agentic.stageAttention.confirmRejectBody",
                  values
                ),
                scope,
                t("agentic.stageAttention.cannotBeUndone"),
              ].join(" ")
            : approveMessage.filter(Boolean).join(" ")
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
