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
  Tooltip,
} from "@patternfly/react-core";
import flex from "@patternfly/react-styles/css/utilities/Flex/flex";
import textStyles from "@patternfly/react-styles/css/utilities/Text/text";

import {
  PlanRun,
  StageAttention,
  StageRun,
  getOrderedStageRuns,
} from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { failureReasonText } from "@app/agentic/run-outcome";
import { useHasSomeScopes } from "@app/auth";
import { ConfirmDialog } from "@app/components/ConfirmDialog";
import { useLinkComponent } from "@app/hooks/useLinkComponent";
import {
  LivePermissionRequest,
  LiveSessionProblem,
} from "@app/queries/agentic";
import { agenticAcpScopes } from "@app/scopes";

import { DiffBlock, OutputBlock } from "./agent-run/transcript/output-block";
import { useGitWriteAccessHint } from "./git-write-access-hint";

export interface WaitingLiveRequests {
  count: number;
  onShowNext: () => void;
}

type FailedStage = Extract<StageAttention, { kind: "failed" }>;
type AwaitingStage = Extract<StageAttention, { kind: "approval" }>;

/**
 * The alert links to the stage's page. On that page it links to the log
 * instead.
 */
interface StageLinkProps {
  reviewStageTo?: (stageRun: StageRun) => string;
  viewLogsTo?: string;
  onViewLogs?: () => void;
}

interface FailedStageAlertProps extends StageLinkProps {
  attention: FailedStage;
  planRun: PlanRun;
  /** What the application's view reports, in place of the stage's own output. */
  failureDetails?: { summary?: string; evidence?: string[] };
  /** Opens the run dialog. Undefined without the scope to run plans. */
  onRunMigrationPlan?: () => void;
  /** Disables Run again, and says why in its tooltip. */
  restartBlockedReason?: string;
}

interface ApprovalAlertProps extends StageLinkProps {
  attention: AwaitingStage;
  /** One action that the agent asks to go on with while its stage runs. */
  permissionRequest?: LivePermissionRequest & { waiting?: WaitingLiveRequests };
  /** Undefined without the scope to decide. The caller reports a failure. */
  onApprove?: (
    stageRun: StageRun,
    requestId?: string
  ) => Promise<unknown> | void;
  /** Rejects the stage, which fails its run, or denies the live request. */
  onReject?: (
    stageRun: StageRun,
    requestId?: string
  ) => Promise<unknown> | void;
  isDeciding?: boolean;
  /** Moves focus on, because the alert and its buttons go after a decision. */
  onDecided?: () => void;
}

export type StageAttentionAlertProps = Omit<
  FailedStageAlertProps & ApprovalAlertProps,
  "attention"
> & { attention: StageAttention };

/** Says what a plan run, or one of its stages, needs from a person. */
export const StageAttentionAlert: React.FC<StageAttentionAlertProps> = ({
  attention,
  ...props
}) => {
  switch (attention.kind) {
    case "failed":
      return <FailedStageAlert attention={attention} {...props} />;
    case "approval":
      return <ApprovalAlert attention={attention} {...props} />;
    // The page's status line says why a stage has not run.
    case "pending":
      return null;
  }
};

const useStageLink = (
  stage: StageRun | undefined,
  { reviewStageTo, viewLogsTo, onViewLogs }: StageLinkProps
) => {
  const { t } = useTranslation();
  const component = useLinkComponent(
    viewLogsTo ?? (stage != null ? reviewStageTo?.(stage) : undefined)
  );
  return component != null
    ? {
        component,
        onClick: onViewLogs,
        children:
          viewLogsTo != null
            ? t("agentic.stageAttention.viewLogs")
            : t("agentic.stageAttention.reviewStage"),
      }
    : undefined;
};

const AlertActions: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => (
  <ActionList>
    <ActionListGroup className={flex.flexWrap}>
      {React.Children.toArray(children).map((action, index) => (
        <ActionListItem key={index}>{action}</ActionListItem>
      ))}
    </ActionListGroup>
  </ActionList>
);

const FailedStageAlert: React.FC<FailedStageAlertProps> = ({
  attention: { stageRun: stage },
  planRun,
  failureDetails,
  onRunMigrationPlan,
  restartBlockedReason,
  ...linkProps
}) => {
  const { t } = useTranslation();
  const stageLink = useStageLink(stage, linkProps);
  // The alert is a summary: the stage page has the rest of the output.
  const output = stage?.output?.split("\n")[0].trim();
  const reason =
    failureDetails != null
      ? failureDetails.summary
      : output || planRun.failureReason;
  const evidence = failureDetails?.evidence ?? [];
  const credentialHint = useGitWriteAccessHint([
    stage?.output,
    planRun.failureReason,
    failureDetails?.summary,
    ...evidence,
  ]);
  const hasBody =
    !!reason ||
    evidence.length > 0 ||
    credentialHint != null ||
    onRunMigrationPlan != null;
  const runAgain = (
    <Button
      variant={ButtonVariant.primary}
      isAriaDisabled={!!restartBlockedReason}
      onClick={onRunMigrationPlan}
    >
      {t("actions.runAgain")}
    </Button>
  );
  return (
    <Alert
      variant="danger"
      isInline
      isLiveRegion
      component="h2"
      title={
        stage == null
          ? t("agentic.stageAttention.runFailedTitle", {
              application: planRun.application?.name ?? planRun.name,
            })
          : t("agentic.stageAttention.failedTitle", { stage: stage.name })
      }
      actionLinks={
        onRunMigrationPlan == null &&
        stageLink != null && <AlertActionLink {...stageLink} />
      }
    >
      {hasBody && (
        <Stack hasGutter>
          {(!!reason || evidence.length > 0) && (
            <StackItem>
              {!!reason && (
                <Content component="p">
                  {failureReasonText(reason, t("agentic.common.turnCancelled"))}
                </Content>
              )}
              {evidence.length > 0 && (
                <Content component="ul">
                  {evidence.map((item) => (
                    <Content component="li" key={item}>
                      {item}
                    </Content>
                  ))}
                </Content>
              )}
            </StackItem>
          )}
          {credentialHint != null && <StackItem>{credentialHint}</StackItem>}
          {onRunMigrationPlan != null && (
            <StackItem>
              <AlertActions>
                {restartBlockedReason ? (
                  <Tooltip content={restartBlockedReason}>{runAgain}</Tooltip>
                ) : (
                  runAgain
                )}
                {stageLink != null && <Button variant="link" {...stageLink} />}
              </AlertActions>
            </StackItem>
          )}
        </Stack>
      )}
    </Alert>
  );
};

/**
 * The whole command or file change of a request. Screen readers do not announce
 * it with the alert, because the sentence above it names the action.
 */
const RequestedAction: React.FC<{
  id: string;
  request: LivePermissionRequest;
  startsExpanded?: boolean;
}> = ({ id, request: { command, change }, startsExpanded }) => {
  const { t } = useTranslation();
  if (command != null) {
    return (
      <StackItem aria-live="off">
        <OutputBlock
          id={id}
          text={withHiddenShown(command)}
          label={t("agentic.stageAttention.commandLabel")}
          copyLabel={t("agentic.stageAttention.copyCommand")}
          isWrapped
          startsExpanded={startsExpanded}
        />
      </StackItem>
    );
  }
  if (change == null) return null;
  const path = withHiddenShown(change.path);
  return (
    <StackItem aria-live="off">
      <Content
        component="p"
        className={`${textStyles.fontFamilyMonospace} ${textStyles.textBreakWord}`}
      >
        {path}
      </Content>
      {change.oldText == null && (
        <Content component="p">
          {t("agentic.stageAttention.writeReplacesFile")}
        </Content>
      )}
      {change.newText === "" && (
        <Content component="p">
          {t("agentic.stageAttention.writeEmptiesFile")}
        </Content>
      )}
      <DiffBlock
        id={id}
        path={path}
        oldText={withHiddenShown(change.oldText ?? "")}
        newText={withHiddenShown(change.newText)}
        isWrapped
        startsExpanded={startsExpanded}
      />
    </StackItem>
  );
};

const ApprovalAlert: React.FC<ApprovalAlertProps> = ({
  attention: { stageRun: stage, next },
  permissionRequest,
  onApprove,
  onReject,
  isDeciding = false,
  onDecided,
  ...linkProps
}) => {
  const { t } = useTranslation();
  const stageLink = useStageLink(stage, linkProps);

  // The dialog decides on what it was opened for. It closes when another stage
  // or request shows, so nobody approves something they have not seen.
  const subjectId = `${stage.stageId}/${permissionRequest?.id ?? ""}`;
  const [opened, setOpened] = React.useState<{
    subjectId: string;
    decision: "approve" | "reject";
  }>();
  if (opened != null && opened.subjectId !== subjectId) setOpened(undefined);
  const isReject = opened?.decision === "reject";
  const focusProps = useFocusOnLeave(onDecided, opened != null);

  const confirm = async () => {
    try {
      const decide = isReject ? onReject : onApprove;
      await decide?.(stage, permissionRequest?.id);
    } catch {
      setOpened(undefined);
      return;
    }
    // The closing dialog returns focus to its button. Close it first, so that
    // onDecided has the last word on focus.
    flushSync(() => setOpened(undefined));
    onDecided?.();
  };

  const action = permissionRequest?.title?.trim();
  const body = permissionRequest != null && (
    // Line breaks stay: on one line, a command can read as a comment.
    <Content component="p" style={{ whiteSpace: "pre-wrap" }}>
      {action
        ? t("agentic.stageAttention.liveBody", {
            agent: stage.agent.name,
            action: withHiddenShown(action),
          })
        : t("agentic.stageAttention.liveBodyNoAction", {
            agent: stage.agent.name,
          })}
    </Content>
  );
  const isLastStage = permissionRequest == null && next == null;
  const approveLabel = isLastStage
    ? t("agentic.stageAttention.approveLast")
    : t("agentic.stageAttention.approve");
  const approveTitle =
    permissionRequest != null
      ? t("agentic.stageAttention.confirmLiveTitle")
      : next != null
        ? t("agentic.stageAttention.confirmApproveTitle", { next: next.name })
        : t("agentic.stageAttention.confirmApproveTitleLast");
  const rejectLabel =
    permissionRequest != null
      ? t("agentic.stageAttention.deny")
      : t("agentic.stageAttention.reject");
  const isStageReject = isReject && permissionRequest == null;
  const waiting = permissionRequest?.waiting;

  return (
    <>
      <Alert
        variant="warning"
        isInline
        isLiveRegion
        component="h2"
        title={t("agentic.stageAttention.approvalTitle", { stage: stage.name })}
        actionLinks={
          onApprove == null &&
          stageLink != null && <AlertActionLink {...stageLink} />
        }
        {...focusProps}
      >
        {(body || onApprove != null) && (
          <Stack hasGutter>
            {body && <StackItem>{body}</StackItem>}
            {permissionRequest != null && (
              <RequestedAction id="stage-request" request={permissionRequest} />
            )}
            {onApprove != null && (
              <StackItem>
                <AlertActions>
                  <Button
                    variant={ButtonVariant.primary}
                    isLoading={isDeciding && !isReject}
                    isDisabled={isDeciding}
                    onClick={() =>
                      setOpened({ subjectId, decision: "approve" })
                    }
                  >
                    {approveLabel}
                  </Button>
                  {onReject != null && (
                    <Button
                      variant={ButtonVariant.secondary}
                      isDisabled={isDeciding}
                      onClick={() =>
                        setOpened({ subjectId, decision: "reject" })
                      }
                    >
                      {rejectLabel}
                    </Button>
                  )}
                  {stageLink != null && (
                    <Button variant="link" {...stageLink} />
                  )}
                  {waiting != null && (
                    <Button
                      variant="link"
                      isDisabled={isDeciding}
                      onClick={waiting.onShowNext}
                    >
                      {t("agentic.stageAttention.showNextRequest", {
                        count: waiting.count,
                      })}
                    </Button>
                  )}
                </AlertActions>
              </StackItem>
            )}
          </Stack>
        )}
      </Alert>
      <ConfirmDialog
        isOpen={opened != null}
        title={
          isStageReject
            ? t("agentic.stageAttention.confirmRejectTitle")
            : isReject
              ? t("agentic.stageAttention.confirmDenyTitle")
              : approveTitle
        }
        titleIconVariant={isStageReject ? "warning" : undefined}
        message={
          isStageReject ? (
            t("agentic.stageAttention.cannotBeUndone")
          ) : permissionRequest != null ? (
            <Stack hasGutter>
              <StackItem>{body}</StackItem>
              <RequestedAction
                id="confirm-request"
                request={permissionRequest}
                // Nobody approves lines that the dialog does not show.
                startsExpanded
              />
              {isReject && (
                <StackItem>
                  {t("agentic.stageAttention.confirmDenyBody")}
                </StackItem>
              )}
            </Stack>
          ) : undefined
        }
        confirmBtnLabel={isReject ? rejectLabel : approveLabel}
        confirmBtnVariant={
          isStageReject ? ButtonVariant.danger : ButtonVariant.primary
        }
        cancelBtnLabel={t("actions.cancel")}
        inProgress={isDeciding}
        onCancel={() => setOpened(undefined)}
        onClose={() => setOpened(undefined)}
        onConfirm={confirm}
      />
    </>
  );
};

export interface LiveSessionNotice {
  problem: LiveSessionProblem;
  isReconnecting: boolean;
  /** The harness then offers the agent's open requests to this page again. */
  onReconnect: () => void;
}

/**
 * Moves focus on when an alert goes while it, or its dialog, holds focus.
 * Focus would otherwise fall to the page body.
 */
export const useFocusOnLeave = (onLeave?: () => void, isDialogOpen = false) => {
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

const LIVE_NOTICE_TITLE_KEYS: Record<LiveSessionProblem, string> = {
  lost: "agentic.stageAttention.liveLostTitle",
  denying: "agentic.stageAttention.liveDenyingTitle",
  refused: "agentic.stageAttention.liveRefusedTitle",
};

/** Shows while the stage page cannot follow the agent's live session. */
export const LiveSessionAlert: React.FC<{
  notice: LiveSessionNotice;
  onLeave?: () => void;
}> = ({ notice, onLeave }) => {
  const { t } = useTranslation();
  const focusProps = useFocusOnLeave(onLeave);
  return (
    <Alert
      variant="warning"
      isInline
      isLiveRegion
      component="h2"
      title={t(LIVE_NOTICE_TITLE_KEYS[notice.problem])}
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
    />
  );
};

const asksApproval = (stageRun: StageRun) =>
  capabilities.liveApprovals && stageRun.requiresApproval;

/**
 * The running stages whose agent may ask something now. Only an open stage
 * page can answer: without one, a request is denied and a question fails the
 * run.
 */
export const useLiveApprovalStages = (
  planRun: PlanRun | undefined,
  exceptStageId?: string
): StageRun[] => {
  const canAttach = useHasSomeScopes(agenticAcpScopes);
  if (!canAttach || planRun == null) return [];
  return getOrderedStageRuns(planRun).filter(
    (stageRun) =>
      (asksApproval(stageRun) || stageRun.asksQuestions === true) &&
      stageRun.status === "Running" &&
      stageRun.stageId !== exceptStageId
  );
};

const LiveApprovalStageAlert: React.FC<{
  stageRun: StageRun;
  stageTo: string;
}> = ({ stageRun, stageTo }) => {
  const { t } = useTranslation();
  const stageLink = useLinkComponent(stageTo);
  // A question fails the run, so it decides the wording.
  const asksQuestions = stageRun.asksQuestions === true;
  return (
    <Alert
      variant="warning"
      isInline
      isLiveRegion
      component="h2"
      title={t(
        asksQuestions
          ? "agentic.stageAttention.liveQuestionStageTitle"
          : "agentic.stageAttention.liveStageTitle",
        { stage: stageRun.name }
      )}
      actionLinks={
        stageLink != null && (
          <AlertActionLink component={stageLink}>
            {t("agentic.stageAttention.viewStage")}
          </AlertActionLink>
        )
      }
    />
  );
};

export const LiveApprovalStagesAlert: React.FC<{
  stageRuns: StageRun[];
  stageTo: (stageRun: StageRun) => string;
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

/**
 * Shows characters that render as nothing by their code, so that nobody
 * approves an action with hidden text.
 */
const withHiddenShown = (text: string) =>
  text.replace(
    /(?![\t\n])[\p{Cc}\p{Zl}\p{Zp}\p{DI}]/gu,
    (hidden) =>
      `<U+${hidden.codePointAt(0)?.toString(16).toUpperCase().padStart(4, "0")}>`
  );
