import * as React from "react";
import { AxiosError } from "axios";
import { useTranslation } from "react-i18next";

import { EntityId, StageAgentRun, StageRun } from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { useHasSomeScopes } from "@app/auth";
import { NotificationsContext } from "@app/components/NotificationsContext";
import {
  LiveSessionProblem,
  useAcpSessions,
  useApproveStageMutation,
} from "@app/queries/agentic";
import { agenticAcpScopes } from "@app/scopes";
import { getAxiosErrorMessage } from "@app/utils/utils";

import {
  LiveSessionNotice,
  WaitingLiveRequests,
} from "../../components/stage-attention-alert";

/** How often the page reads the agent runs while one starts, so it attaches soon after the agent listens. */
const STARTING_POLL_MS = 1_000;
/**
 * How long the page reads that often for each step of an agent run's start
 * (Pending, then Running before the agent listens), from when it first saw
 * that step; then the usual pace. A pod that cannot be scheduled keeps an
 * agent run Pending for as long as nothing changes.
 */
const STARTING_POLL_WINDOW_MS = 60_000;

/** The agent run is starting: its pod, then its ACP endpoint. */
const isStartingRun = (agentRun: StageAgentRun) =>
  agentRun.phase === "Pending" ||
  (agentRun.phase === "Running" && agentRun.acpReady === false);

/** The notices' order: a refusal first, then a lost session, then denied requests. */
const PROBLEM_ORDER: readonly LiveSessionProblem[] = [
  "refused",
  "lost",
  "denying",
];

/**
 * A live permission request the stage page shows. `id` names it among the
 * requests of every agent run of the stage (`LiveSessionRequest.key`): the
 * agent's own ids repeat across applications.
 */
export interface StagePermissionRequest {
  id: string;
  /** What the agent asks to run. */
  title?: string;
  /** In a run on several applications, the application whose agent asks. */
  applicationName?: string;
  /** In a run on several applications, the id of that application. */
  applicationId?: number;
  /** The stage's other requests, which wait while this one shows. */
  waiting?: WaitingLiveRequests;
}

/** The agent asked a question the page holds and does not answer. */
export interface LiveQuestionNotice {
  /** In a run on several applications, when one application's agent asks. */
  applicationName?: string;
}

/**
 * Approves a stage of a plan run, for the plan run page and the stage page
 * alike. The returned promise rejects on failure, so `StageAttentionAlert`
 * closes its confirm either way.
 *
 * With durable stage approvals (`stageApproval`) `approve` sends the
 * stage's decision: a "{stage} approved" toast on success, the server's
 * message on failure.
 *
 * Otherwise approvals are live (`liveApprovals`): the stage page passes
 * the stage and its agent runs (`live`), and while the stage requires
 * approval the page attaches to the live session of each agent run that
 * runs and listens (with `agenticAcpScopes`): in a run on several
 * applications every application's agent asks on its own, and a request no
 * page is attached for is denied at once. `permissionRequest` is the oldest
 * request across them, or the one the user moved to with
 * `waiting.onShowNext`, which counts the others (each harness times its
 * requests on its own, so one that waits unseen can be denied); `approve`
 * lets the agent go ahead with the request its confirm was opened for
 * (`requestId`), never another one; a toast then says what the agent did
 * ("Request approved" once the action runs), or that the request had
 * already closed and nothing was sent. A request that closes without this
 * page's answer is reported in a toast.
 * `liveSessions` are the page's notices while it cannot approve some agent
 * run's requests (the session lost, or requests denied after one went
 * unanswered), one per problem, and `liveQuestion` says when an agent asked
 * a question the page cannot answer. While an agent run of the stage
 * starts, the agent runs are read every second (for up to a minute per
 * step of its start), so the page attaches soon after the agent listens.
 * Without a request `approve` is undefined, as on a page that passes no `live`.
 */
export const useApproveStage = (
  runId: EntityId,
  live?: {
    stageRun?: StageRun;
    /** The stage's agent runs, one per application. */
    agentRuns?: readonly StageAgentRun[];
    /** The run is on several applications: notices name the application. */
    isSeveral?: boolean;
    /**
     * Reads the agent runs again (a query's `refetch`). Called with
     * `cancelRefetch: false`: a read still under way is kept, not replaced.
     */
    refetchAgentRuns?: (options?: { cancelRefetch?: boolean }) => unknown;
  }
) => {
  const { t } = useTranslation();
  const { pushNotification } = React.useContext(NotificationsContext);
  const { mutateAsync, isPending } = useApproveStageMutation(
    () => undefined,
    (error: AxiosError) =>
      pushNotification({
        title: getAxiosErrorMessage(error),
        variant: "danger",
      })
  );
  const approve = (stageRun: StageRun) =>
    mutateAsync({ runId, stageId: stageRun.stageId }).then(() =>
      pushNotification({
        title: t("agentic.planRun.stageApproved", { stage: stageRun.name }),
        variant: "success",
      })
    );

  const canAttach = useHasSomeScopes(agenticAcpScopes);
  const isAttachable =
    capabilities.liveApprovals &&
    canAttach &&
    live?.stageRun?.requiresApproval === true;
  const agentRuns = isAttachable ? (live?.agentRuns ?? []) : [];
  const session = useAcpSessions(
    agentRuns
      .filter(
        (agentRun) => agentRun.phase === "Running" && agentRun.acpReady === true
      )
      .map((agentRun) => agentRun.name),
    {
      onClosedElsewhere: (closure) =>
        pushNotification(
          closure === "denied"
            ? {
                title: t("agentic.stageAttention.liveDenied"),
                message: t("agentic.stageAttention.liveDeniedBody"),
                variant: "warning",
              }
            : {
                title: t("agentic.stageAttention.liveAnsweredElsewhere"),
                message: t("agentic.stageAttention.liveAnsweredElsewhereBody"),
                variant: "info",
              }
        ),
      onApproved: (outcome) =>
        pushNotification(
          outcome === "ran"
            ? {
                title: t("agentic.stageAttention.liveApproved"),
                variant: "success",
              }
            : outcome === "failed"
              ? {
                  title: t("agentic.stageAttention.liveActionFailed"),
                  message: t("agentic.stageAttention.liveActionFailedBody"),
                  variant: "warning",
                }
              : {
                  title: t("agentic.stageAttention.liveApprovalSent"),
                  // Without transcripts there is no tab to read on in.
                  message: capabilities.agentRunTranscript
                    ? t("agentic.stageAttention.liveApprovalSentBody")
                    : t(
                        "agentic.stageAttention.liveApprovalSentBodyNoTranscript"
                      ),
                  variant: "info",
                }
        ),
    }
  );

  // The harness denies the agent's asks until a page attaches: while an
  // agent run starts (its pod, then its ACP endpoint), read the agent runs
  // every second rather than at the usual pace, for up to a minute per
  // step. A read slower than that is never cancelled by the next one (the
  // query's `refetch` would by default), so each read arrives.
  // Each step as "{phase} {agent run}", one per line (names have neither).
  const startingSteps = agentRuns
    .filter(isStartingRun)
    .map((agentRun) => `${agentRun.phase} ${agentRun.name}`)
    .join("\n");
  const refetchAgentRuns = React.useRef(live?.refetchAgentRuns);
  React.useEffect(() => {
    refetchAgentRuns.current = live?.refetchAgentRuns;
  });
  // When the page first saw each step.
  const stepsSeen = React.useRef(new Map<string, number>());
  React.useEffect(() => {
    const steps = startingSteps === "" ? [] : startingSteps.split("\n");
    const seen = stepsSeen.current;
    const now = Date.now();
    [...seen.keys()]
      .filter((step) => !steps.includes(step))
      .forEach((step) => seen.delete(step));
    steps.forEach((step) => {
      if (!seen.has(step)) seen.set(step, now);
    });
    if (steps.length === 0) return;
    const timer = setInterval(() => {
      const at = Date.now();
      if (
        steps.every(
          (step) => at - (seen.get(step) ?? at) >= STARTING_POLL_WINDOW_MS
        )
      ) {
        clearInterval(timer);
        return;
      }
      void refetchAgentRuns.current?.({ cancelRefetch: false });
    }, STARTING_POLL_MS);
    return () => clearInterval(timer);
  }, [startingSteps]);

  const applicationOf = (agentRunName: string) =>
    live?.isSeveral
      ? agentRuns.find((agentRun) => agentRun.name === agentRunName)
          ?.application
      : undefined;
  const applicationNameOf = (agentRunName: string) =>
    applicationOf(agentRunName)?.name;
  // The request shown: the one the user moved to while it is open, else
  // the oldest.
  const [shownKey, setShownKey] = React.useState<string>();
  const { requests } = session;
  const shownIndex = Math.max(
    0,
    requests.findIndex(({ key }) => key === shownKey)
  );
  const pending = requests[shownIndex];
  const others = requests.filter((_, index) => index !== shownIndex);
  const requester =
    pending != null ? applicationOf(pending.agentRun) : undefined;
  const otherApplications = live?.isSeveral
    ? [
        ...new Set(
          others.flatMap(({ agentRun }) => {
            const name = applicationNameOf(agentRun);
            return name != null ? [name] : [];
          })
        ),
      ]
    : [];
  const request: StagePermissionRequest | undefined =
    pending != null
      ? {
          id: pending.key,
          title: pending.title,
          applicationName: requester?.name,
          ...(requester != null ? { applicationId: requester.id } : {}),
          ...(others.length > 0
            ? {
                waiting: {
                  count: others.length,
                  ...(otherApplications.length > 0
                    ? { applicationNames: otherApplications }
                    : {}),
                  onShowNext: () =>
                    setShownKey(
                      requests[(shownIndex + 1) % requests.length]?.key
                    ),
                },
              }
            : {}),
        }
      : undefined;
  const approveRequest = async (_stageRun: StageRun, requestId?: string) => {
    if (requestId == null) return;
    if (!session.approve(requestId)) {
      pushNotification({
        title: t("agentic.stageAttention.liveNotSent"),
        message: t("agentic.stageAttention.liveNotSentBody"),
        variant: "warning",
      });
    }
  };

  // A session that shows a request works; the others' problems, one notice
  // per problem, each with Reconnect for its own sessions.
  const troubled = session.states.filter(
    (state) => state.problem != null && !state.hasRequest
  );
  const liveSessions = PROBLEM_ORDER.flatMap((problem): LiveSessionNotice[] => {
    const group = troubled.filter((state) => state.problem === problem);
    if (group.length === 0) return [];
    return [
      {
        problem,
        // The role is the user's: a refusal is the same for every application.
        applicationName:
          group.length === 1 && problem !== "refused"
            ? applicationNameOf(group[0].agentRun)
            : undefined,
        ...(live?.isSeveral ? { applicationCount: group.length } : {}),
        isReconnecting: group.every((state) => state.isReconnecting),
        onReconnect: () =>
          group
            .filter((state) => !state.isReconnecting)
            .forEach((state) => session.reconnect(state.agentRun)),
      },
    ];
  });
  const asking = session.states.filter((state) => state.hasQuestion);

  return {
    approve: capabilities.stageApproval
      ? approve
      : request != null
        ? approveRequest
        : undefined,
    isApproving: isPending,
    /**
     * The live permission request of the stage's agent runs the page shows
     * (the oldest, or the one moved to), with the others that wait.
     */
    permissionRequest: request,
    /** Why the page cannot approve some agent run's requests, with the way back. */
    liveSessions,
    /** An agent asked a question the page cannot answer. */
    liveQuestion:
      asking.length > 0
        ? ({
            applicationName:
              asking.length === 1
                ? applicationNameOf(asking[0].agentRun)
                : undefined,
          } satisfies LiveQuestionNotice)
        : undefined,
  };
};
