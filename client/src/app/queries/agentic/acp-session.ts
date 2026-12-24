import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import axios from "axios";

import { TranscriptDiff } from "@app/agentic";
import {
  FoldedTranscript,
  STEADY_MS,
  TranscriptFolder,
} from "@app/agentic/adapters";
import {
  AcpSession,
  AcpSessionCallbacks,
  ElicitationOutcome,
  ElicitationRequest,
  PermissionOutcome,
} from "@app/api/agentic/acp";
import { getAgentRun, getAgenticAcpUrl, mintAcpNonce } from "@app/api/rest";

import { isNotFoundError } from "../retry";

import { agenticKeys } from "./keys";

/**
 * How many connections in a row may fail or break early before the page gives
 * up.
 */
const MAX_DROPS = 5;
/** The delay before the second try. It doubles with each further one. */
const REDIAL_DELAY_MS = 2_000;
/**
 * How long connecting may take. The Hub waits up to 45 s for the agent's pod
 * and then gives a reason, so this limit is longer.
 */
const DIAL_MS = 60_000;
/** How long the page waits for word that an approved action runs. */
const CONFIRM_MS = 5_000;

export interface LivePermissionRequest {
  /**
   * The request's ACP id with the name of its agent run, because every run
   * counts its requests from one.
   */
  id: string;
  /** What the agent wants to run, such as "shell · mvn verify", cut if long. */
  title?: string;
  /** The whole command. */
  command?: string;
  /** What the agent wants to write to a file. */
  change?: TranscriptDiff;
  canDeny?: boolean;
}

export type LiveSessionQuestion = Pick<
  ElicitationRequest,
  "id" | "message" | "requestedSchema"
>;

/**
 * Another session answered the request, or nobody did in time and it was
 * denied.
 */
export type LivePermissionClosure = "answered" | "denied";

/**
 * Another session answered the question, nobody did in time, or it closed while
 * the page was not connected ("unseen").
 */
export type LiveQuestionClosure = "answered" | "expired" | "unseen";

/**
 * What happened after this page approved a request: the action ran, it failed,
 * or the agent did not say in time.
 */
export type LiveApprovalOutcome = "ran" | "failed" | "unconfirmed";

/**
 * Why the page cannot show the agent's requests.
 * - `lost`: the connection broke too many times.
 * - `denying`: a request went unanswered, so the harness denies the next ones
 *   until a page connects again or answers one.
 * - `refused`: the user may not open the session, so a new try cannot help.
 */
export type LiveSessionProblem = "lost" | "denying" | "refused";

/**
 * A request or a question that is open. Settling its promise sends an answer
 * that counts for every viewer, so it stays open until the user answers or the
 * harness reports that it closed.
 */
interface HeldAsk {
  /** Absent when the agent does not offer to allow the action once. */
  approve?: () => void;
  /** Absent when the agent does not offer to reject the action once. */
  deny?: () => void;
  answer?: (outcome: ElicitationOutcome) => void;
  /**
   * Settles the promise after the request closed elsewhere. This sends nothing.
   */
  release: () => void;
}

/** For a request that this page must not answer. */
const unanswered = <T>() => new Promise<T>(() => undefined);

const isRefused = (error: unknown) =>
  axios.isAxiosError(error) &&
  (error.response?.status === 401 || error.response?.status === 403);

const isGone = (run: string) =>
  getAgentRun(run).then(
    () => false,
    (error: unknown) => {
      if (isNotFoundError(error)) return true;
      throw error;
    }
  );

/**
 * The harness closes a request with "cancel" when nobody answered it in time.
 */
const isCancel = (result: unknown) => {
  const closed = result as
    (Partial<PermissionOutcome> & { action?: string }) | undefined;
  return (
    closed?.outcome?.outcome === "cancelled" || closed?.action === "cancel"
  );
};

/**
 * What goose's shell, write and edit tools would do. The title starts with the
 * name of the tool. The arguments do not tell the tools apart, because goose
 * also passes on those that a tool ignores.
 */
const requestedAction = (
  title = "",
  { command, path, content, before, after }: Record<string, unknown> = {}
): Pick<LivePermissionRequest, "command" | "change"> => {
  const tool = title.split(" · ")[0];
  if (tool === "shell" && typeof command === "string") return { command };
  if (typeof path !== "string") return {};
  if (tool === "write" && typeof content === "string") {
    return { change: { path, newText: content } };
  }
  if (
    tool === "edit" &&
    typeof before === "string" &&
    typeof after === "string"
  ) {
    // The added line break makes a change of the last one show as a line.
    return {
      change: { path, oldText: `${before}\n`, newText: `${after}\n` },
    };
  }
  return {};
};

interface SessionView {
  /** The agent run that the rest belongs to. */
  agentRun?: string;
  /** Oldest first. */
  requests: readonly LivePermissionRequest[];
  /** Oldest first. */
  questions: readonly LiveSessionQuestion[];
  isAttached: boolean;
  problem?: LiveSessionProblem;
  isReconnecting: boolean;
}

const CLOSED: SessionView = {
  requests: [],
  questions: [],
  isAttached: false,
  isReconnecting: false,
};

/** What the page keeps of a session while it is not connected. */
interface KeptSession {
  folder: TranscriptFolder;
  /** When the connection was lost. */
  closedAt?: string;
  /**
   * The questions that were open then. The harness offers those that still are.
   */
  missed: Set<string>;
}

/** The harness denies no more once it offers a request or gets an answer. */
const forwarding = ({ problem }: SessionView) => ({
  problem: problem === "denying" ? undefined : problem,
});

/**
 * Adds a request in the order of the ids, oldest first. The harness offers the
 * open ones in any order and can offer one twice.
 */
const withAsk = <T extends { id: string }>(asks: readonly T[], ask: T) =>
  [...asks.filter(({ id }) => id !== ask.id), ask].sort((a, b) =>
    a.id.localeCompare(b.id, undefined, { numeric: true })
  );

const EMPTY_FOLD: FoldedTranscript = { entries: [], usage: {} };

/**
 * The live session of an agent run: what the agent does, the requests it wants
 * approved and the questions it asks. All of them share this one session,
 * because a session that ignores a request denies it for every viewer.
 *
 * While `isLive` the page stays connected. A broken connection is tried again
 * with growing delays, because the harness denies every request while no page
 * is connected. A connection that worked for a while resets the count.
 *
 * When a page connects, the harness repeats only its latest plan, push and
 * notices, and the open requests. So the transcript starts at the first
 * connection, marks each gap, and stays until the page is left.
 */
export const useAcpSession = (
  agentRun: string | undefined,
  {
    isLive,
    hasEnded = false,
    onClosedElsewhere,
    onQuestionClosed,
    onApproved,
  }: {
    /** The agent run is running and listens. */
    isLive: boolean;
    hasEnded?: boolean;
    /** A request closed without this page's answer. */
    onClosedElsewhere?: (closure: LivePermissionClosure) => void;
    onQuestionClosed?: (closure: LiveQuestionClosure) => void;
    /** What happened after an approval. */
    onApproved?: (outcome: LiveApprovalOutcome) => void;
  }
) => {
  const queryClient = useQueryClient();
  const attachTo = isLive ? agentRun : undefined;
  const [view, setView] = useState(CLOSED);
  const [folds, setFolds] = useState<Record<string, FoldedTranscript>>({});
  const kept = useRef(new Map<string, KeptSession>());
  // The open requests and questions by id.
  const held = useRef(new Map<string, HeldAsk>());
  const stop = useRef<() => void>();
  // Approvals that the agent has not confirmed, by tool call id. They stay
  // after the session closes, so that each one still gets its result.
  const awaiting = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const listeners = useRef({ onClosedElsewhere, onQuestionClosed, onApproved });
  useEffect(() => {
    listeners.current = { onClosedElsewhere, onQuestionClosed, onApproved };
  });

  const forget = useCallback((id: string) => {
    held.current.delete(id);
    const isOther = (ask: { id: string }) => ask.id !== id;
    setView((current) => ({
      ...current,
      ...forwarding(current),
      requests: current.requests.filter(isOther),
      questions: current.questions.filter(isOther),
    }));
  }, []);

  const reportMissed = useCallback((run: string) => {
    const missed = kept.current.get(run)?.missed;
    if (missed == null || missed.size === 0) return;
    missed.clear();
    listeners.current.onQuestionClosed?.("unseen");
  }, []);

  /** Connects to the session of `run` and returns what closes it. */
  const open = useCallback(
    (run: string) => {
      // Ends the connection, or the attempt to open one.
      let dialing: AbortController | undefined;
      // The delay before the next try, or the time limit of this one.
      let timer: ReturnType<typeof setTimeout> | undefined;
      let drops = 0;
      let isFollowing = false;
      const past = kept.current.get(run) ?? {
        folder: new TranscriptFolder(),
        missed: new Set<string>(),
      };
      kept.current.set(run, past);
      const idOf = (acpId: string) => `${run} ${acpId}`;
      const show = (change: (current: SessionView) => Partial<SessionView>) =>
        setView((current) => ({
          ...current,
          ...change(current),
          agentRun: run,
        }));
      const showFold = () => {
        const fold = past.folder.result();
        setFolds((current) => ({ ...current, [run]: fold }));
      };
      // An update can arrive before `connect` returns, and the gap belongs
      // before it.
      const follow = () => {
        isFollowing = true;
        if (past.closedAt == null) return;
        past.folder.gap(past.closedAt, new Date().toISOString());
        past.closedAt = undefined;
      };
      const markClosed = () => {
        if (isFollowing) past.closedAt = new Date().toISOString();
        isFollowing = false;
      };
      const forgetAll = () => {
        held.current.forEach((ask, id) => {
          if (ask.answer != null) past.missed.add(id);
        });
        held.current.clear();
      };
      const report = (toolCallId: string, outcome: LiveApprovalOutcome) => {
        clearTimeout(awaiting.current.get(toolCallId));
        awaiting.current.delete(toolCallId);
        listeners.current.onApproved?.(outcome);
      };
      const awaitAction = (toolCallId?: string) => {
        if (toolCallId == null) {
          listeners.current.onApproved?.("unconfirmed");
          return;
        }
        awaiting.current.set(
          toolCallId,
          setTimeout(() => report(toolCallId, "unconfirmed"), CONFIRM_MS)
        );
      };
      const endDial = () => {
        dialing?.abort();
        clearTimeout(timer);
        markClosed();
        forgetAll();
      };
      const giveUp = (problem?: LiveSessionProblem) => {
        endDial();
        show(() => ({ ...CLOSED, problem }));
      };
      // The connection may be gone because the run ended, and its new phase
      // then stops the tries.
      const readAgentRuns = () =>
        void queryClient.invalidateQueries(
          { queryKey: agenticKeys.group("agentRunObservability") },
          { cancelRefetch: false }
        );

      const callbacksOf = (isOver: () => boolean): AcpSessionCallbacks => ({
        onPermissionRequest: (request) => {
          if (isOver()) return unanswered();
          show(forwarding);
          return new Promise<PermissionOutcome>((resolve) => {
            const id = idOf(request.id);
            const optionOf = (kind: string) =>
              request.options.find((option) => option.kind === kind)?.optionId;
            const allowId = optionOf("allow_once");
            const rejectId = optionOf("reject_once");
            const toolCallId = request.toolCall?.toolCallId;
            const hold = (isHeld: boolean) => {
              if (toolCallId == null) return;
              past.folder.hold(toolCallId, isHeld);
              showFold();
            };
            const select = (optionId: string) => {
              resolve({ outcome: { outcome: "selected", optionId } });
              hold(false);
            };
            hold(true);
            held.current.set(id, {
              approve:
                allowId != null
                  ? () => {
                      select(allowId);
                      awaitAction(toolCallId);
                    }
                  : undefined,
              deny: rejectId != null ? () => select(rejectId) : undefined,
              release: () => {
                resolve({ outcome: { outcome: "cancelled" } });
                hold(false);
              },
            });
            if (allowId != null) {
              const { title, rawInput } = request.toolCall ?? {};
              show(({ requests }) => ({
                requests: withAsk(requests, {
                  id,
                  title,
                  ...requestedAction(title, rawInput),
                  canDeny: rejectId != null,
                }),
              }));
            }
          });
        },
        onElicitation: ({ id: acpId, message, requestedSchema }) => {
          if (isOver()) return unanswered();
          const id = idOf(acpId);
          past.missed.delete(id);
          follow();
          past.folder.question(acpId, message, new Date().toISOString());
          showFold();
          return new Promise<ElicitationOutcome>((resolve) => {
            held.current.set(id, {
              answer: resolve,
              release: () => resolve({ action: "cancel" }),
            });
            show((current) => ({
              ...forwarding(current),
              questions: withAsk(current.questions, {
                id,
                message,
                requestedSchema,
              }),
            }));
          });
        },
        onAskResolved: (acpId, result) => {
          const id = idOf(acpId);
          const ask = held.current.get(id);
          if (isOver() || ask == null) return;
          // The request is closed already, so settling it sends nothing.
          ask.release();
          forget(id);
          const isDenied = isCancel(result);
          if (ask.answer != null) {
            // An unanswered question fails the run, so there is no session to
            // come back to.
            listeners.current.onQuestionClosed?.(
              isDenied ? "expired" : "answered"
            );
          } else if (isDenied) {
            // The harness now denies the next requests. This also holds while
            // the page connects again, because the harness closed this request
            // before it saw the page.
            show(() => ({ problem: "denying", isReconnecting: false }));
          }
          // The user only saw a request that this page could approve.
          if (ask.approve == null) return;
          listeners.current.onClosedElsewhere?.(
            isDenied ? "denied" : "answered"
          );
        },
        onUpdate: (update) => {
          // An update that arrives after the session closed would land behind
          // the gap.
          if (isOver()) return;
          follow();
          past.folder.apply(update, new Date().toISOString());
          showFold();
          const { toolCallId, status } = update;
          if (
            update.sessionUpdate !== "tool_call_update" ||
            typeof toolCallId !== "string" ||
            !awaiting.current.has(toolCallId)
          ) {
            return;
          }
          if (status === "in_progress" || status === "completed") {
            report(toolCallId, "ran");
          } else if (status === "failed") {
            report(toolCallId, "failed");
          }
        },
      });

      const drop = (isSteady = false) => {
        endDial();
        awaiting.current.forEach((_, toolCallId) =>
          report(toolCallId, "unconfirmed")
        );
        drops = isSteady ? 0 : drops + 1;
        readAgentRuns();
        if (drops > MAX_DROPS) {
          giveUp("lost");
          return;
        }
        // Trying again shows no problem, except after the user chose Reconnect.
        show(({ isReconnecting, problem }) => ({
          ...CLOSED,
          isReconnecting,
          problem: isReconnecting ? problem : undefined,
        }));
        timer = setTimeout(
          () => void dial(),
          isSteady ? 0 : REDIAL_DELAY_MS * 2 ** (drops - 1)
        );
      };

      const dial = async () => {
        const { signal } = (dialing = new AbortController());
        const isOver = () => signal.aborted;
        timer = setTimeout(drop, DIAL_MS);
        try {
          const nonce = await mintAcpNonce(run);
          // The Hub gives no nonce when the agent run is deleted, or when its
          // version has no nonces and accepts a connection without one.
          if (nonce == null && (await isGone(run))) {
            if (isOver()) return;
            readAgentRuns();
            giveUp();
            return;
          }
          if (isOver()) return;
          // Until `connect` returns, the harness may repeat earlier notices.
          past.folder.startReplay();
          const connected = await AcpSession.connect({
            url: getAgenticAcpUrl(run, nonce ?? undefined),
            callbacks: callbacksOf(isOver),
            signal,
          });
          if (isOver()) return;
          clearTimeout(timer);
          past.folder.endReplay();
          follow();
          showFold();
          // The harness may have started to deny requests before the page
          // connected.
          show(({ isReconnecting, problem }) => ({
            isAttached: true,
            problem: isReconnecting ? undefined : problem,
            isReconnecting: false,
          }));
          // The harness offers every open question before `connect` returns, so
          // one that is missing now has closed.
          reportMissed(run);
          const attachedAt = Date.now();
          connected.onClosed(() => {
            if (isOver()) return;
            // Some proxies cut an idle connection every minute, which must not
            // use up the tries.
            drop(Date.now() - attachedAt >= STEADY_MS);
          });
        } catch (error) {
          if (isOver()) return;
          if (isRefused(error)) giveUp("refused");
          else drop();
        }
      };

      // React's StrictMode mounts twice, and the first mount must not ask for a
      // nonce.
      timer = setTimeout(() => void dial(), 0);
      return endDial;
    },
    [queryClient, forget, reportMissed]
  );

  useEffect(() => {
    if (attachTo == null) return;
    stop.current = open(attachTo);
    return () => {
      stop.current?.();
      setView(CLOSED);
    };
  }, [attachTo, open]);
  useEffect(() => {
    const sent = awaiting.current;
    return () => {
      sent.forEach((wait) => clearTimeout(wait));
      sent.clear();
    };
  }, [agentRun]);
  // This effect comes after the one that closes the session of a run that
  // ended.
  useEffect(() => {
    if (agentRun != null && hasEnded) reportMissed(agentRun);
  }, [agentRun, hasEnded, reportMissed]);

  const { entries: transcript, usage } =
    (agentRun != null ? folds[agentRun] : undefined) ?? EMPTY_FOLD;
  const { requests, questions, isAttached, problem, isReconnecting } =
    attachTo != null && view.agentRun === attachTo ? view : CLOSED;

  /** Returns false, and sends nothing, when the request has closed. */
  const decide = (id: string, decision: "approve" | "deny") => {
    const send = held.current.get(id)?.[decision];
    if (send == null) return false;
    forget(id);
    send();
    return true;
  };

  /** Returns false, and sends nothing, when the question has closed. */
  const answer = (id: string, outcome: ElicitationOutcome) => {
    const send = held.current.get(id)?.answer;
    if (send == null) return false;
    forget(id);
    send(outcome);
    return true;
  };

  const reconnect = () => {
    if (attachTo == null || problem == null || isReconnecting) return;
    stop.current?.();
    setView({ ...CLOSED, agentRun: attachTo, problem, isReconnecting: true });
    stop.current = open(attachTo);
  };

  return {
    /** Oldest first. */
    requests,
    approve: (id: string) => decide(id, "approve"),
    deny: (id: string) => decide(id, "deny"),
    /** The oldest open question. */
    question: questions.at(0),
    answer,
    /** The page is connected and shows what the agent does as it happens. */
    isAttached,
    problem,
    isReconnecting,
    reconnect,
    transcript,
    usage,
  };
};
