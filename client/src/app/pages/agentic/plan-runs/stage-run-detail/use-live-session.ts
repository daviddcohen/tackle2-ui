import * as React from "react";
import { useTranslation } from "react-i18next";

import { StageAgentRun, StageRun, isTerminalRunPhase } from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { ElicitationOutcome } from "@app/api/agentic/acp";
import { useHasSomeScopes } from "@app/auth";
import { NotificationsContext } from "@app/components/NotificationsContext";
import {
  LiveApprovalOutcome,
  LivePermissionClosure,
  LivePermissionRequest,
  LiveQuestionClosure,
  useAcpSession,
} from "@app/queries/agentic";
import { agenticAcpScopes } from "@app/scopes";

import {
  LiveSessionNotice,
  WaitingLiveRequests,
} from "../../components/stage-attention-alert";

/**
 * How often the page reads an agent run that is starting. The harness denies
 * every request until a page is connected, so the page has to connect soon.
 */
const STARTING_POLL_MS = 1_000;
/**
 * An agent run whose pod cannot be scheduled stays Pending, so the page reads
 * it this often for a minute only.
 */
const MAX_STARTING_READS = 60;

/** A locale key and the variant of the toast. */
type Toast = [key: string, variant: "success" | "info" | "warning"];

const REQUEST_CLOSED: Record<LivePermissionClosure, Toast> = {
  answered: ["agentic.stageAttention.liveAnsweredElsewhere", "info"],
  denied: ["agentic.stageAttention.liveDenied", "warning"],
};
const QUESTION_CLOSED: Record<LiveQuestionClosure, Toast> = {
  answered: ["agentic.stageAttention.questionAnsweredElsewhere", "info"],
  expired: ["agentic.stageAttention.questionExpired", "warning"],
  unseen: ["agentic.stageAttention.questionMissed", "warning"],
};
const APPROVAL_OUTCOME: Record<LiveApprovalOutcome, Toast> = {
  ran: ["agentic.stageAttention.liveApproved", "success"],
  failed: ["agentic.stageAttention.liveActionFailed", "warning"],
  unconfirmed: ["agentic.stageAttention.liveApprovalSent", "info"],
};

const isStartingRun = (agentRun: StageAgentRun) =>
  agentRun.phase === "Pending" ||
  (agentRun.phase === "Running" && agentRun.acpReady === false);

export interface StagePermissionRequest extends LivePermissionRequest {
  /** The other open requests. */
  waiting?: WaitingLiveRequests;
}

/**
 * The live session on the stage page. The page connects when the user may, and
 * when the stage has something to show in it: requests for approval, questions,
 * or a transcript that the Hub does not keep.
 */
export const useLiveSession = ({
  stageRun,
  agentRun,
  refetchAgentRun,
}: {
  stageRun?: StageRun;
  agentRun?: StageAgentRun;
  /** Reads the agent run again. */
  refetchAgentRun?: (options?: { cancelRefetch?: boolean }) => unknown;
}) => {
  const { t } = useTranslation();
  const { pushNotification } = React.useContext(NotificationsContext);
  const notify = ([key, variant]: Toast) =>
    pushNotification({ title: t(key), variant });
  const canAttach = useHasSomeScopes(agenticAcpScopes);
  const isFollowed =
    canAttach &&
    stageRun != null &&
    ((capabilities.liveApprovals && stageRun.requiresApproval) ||
      stageRun.asksQuestions === true ||
      !capabilities.agentRunTranscript);
  const session = useAcpSession(agentRun?.name, {
    isLive:
      isFollowed && agentRun?.phase === "Running" && agentRun.acpReady === true,
    hasEnded: agentRun != null && isTerminalRunPhase(agentRun.phase),
    onClosedElsewhere: (closure) => notify(REQUEST_CLOSED[closure]),
    onQuestionClosed: (closure) => notify(QUESTION_CLOSED[closure]),
    onApproved: (outcome) => notify(APPROVAL_OUTCOME[outcome]),
  });

  // The next read must not cancel one that is still under way, or a slow Hub
  // would never deliver one.
  const startingStep =
    isFollowed && agentRun != null && isStartingRun(agentRun)
      ? `${agentRun.phase} ${agentRun.name}`
      : undefined;
  React.useEffect(() => {
    if (startingStep == null || refetchAgentRun == null) return;
    let reads = 0;
    const timer = setInterval(() => {
      reads += 1;
      if (reads >= MAX_STARTING_READS) clearInterval(timer);
      void refetchAgentRun({ cancelRefetch: false });
    }, STARTING_POLL_MS);
    return () => clearInterval(timer);
  }, [startingStep, refetchAgentRun]);

  // The request that the user moved to, or else the oldest one.
  const [shownId, setShownId] = React.useState<string>();
  const { requests } = session;
  const shownIndex = Math.max(
    0,
    requests.findIndex(({ id }) => id === shownId)
  );
  const pending = requests[shownIndex];
  const others = requests.filter((_, index) => index !== shownIndex);
  const request: StagePermissionRequest | undefined =
    pending != null
      ? {
          ...pending,
          ...(others.length > 0
            ? {
                waiting: {
                  count: others.length,
                  onShowNext: () =>
                    setShownId(
                      requests[(shownIndex + 1) % requests.length]?.id
                    ),
                },
              }
            : {}),
        }
      : undefined;
  const approveRequest = async (_stageRun: StageRun, requestId?: string) => {
    if (requestId == null) return;
    if (!session.approve(requestId)) {
      notify(["agentic.stageAttention.liveNotSent", "warning"]);
    }
  };

  const denyRequest = async (_stageRun: StageRun, requestId?: string) => {
    if (requestId == null) return;
    notify(
      session.deny(requestId)
        ? ["agentic.stageAttention.liveDenialSent", "info"]
        : ["agentic.stageAttention.liveNotSent", "warning"]
    );
  };

  const answerQuestion = (id: string, outcome: ElicitationOutcome) => {
    if (!session.answer(id, outcome))
      notify(["agentic.stageAttention.questionNotSent", "warning"]);
    else if (outcome.action === "accept") {
      notify(["agentic.stageAttention.questionAnswered", "success"]);
    } else notify(["agentic.stageAttention.questionDeclined", "success"]);
  };

  const { problem, isReconnecting, reconnect } = session;
  // A session that offers a request works, whatever went wrong before.
  const liveSession: LiveSessionNotice | undefined =
    problem != null && request == null
      ? { problem, isReconnecting, onReconnect: reconnect }
      : undefined;
  return {
    permissionRequest: request,
    approveRequest: request != null ? approveRequest : undefined,
    denyRequest: request?.canDeny ? denyRequest : undefined,
    liveSession,
    liveQuestion: session.question,
    answerQuestion,
    liveTranscript: session.transcript,
    liveUsage: session.usage,
    isLiveAttached: session.isAttached,
  };
};
