import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import axios from "axios";

import {
  AcpSession,
  AcpSessionCallbacks,
  PermissionOutcome,
} from "@app/api/agentic/acp";
import { getAgenticAcpUrl, mintAcpNonce } from "@app/api/rest";

import { agenticKeys } from "./keys";

/** Re-dials allowed within `DROP_WINDOW_MS` before the page stops trying. */
const MAX_DROPS = 5;
const DROP_WINDOW_MS = 10 * 60_000;
/** The first re-dial's delay; each further drop in the window doubles it (2 s to 32 s). */
const REDIAL_DELAY_MS = 2_000;
/** How long an approval waits for the agent's word that the action runs. */
const CONFIRM_MS = 5_000;

/** A permission request of the agent that this page can approve. */
export interface LivePermissionRequest {
  /** The request's ACP id (`kperm-<n>`). */
  id: string;
  /** What the agent asks to run, as the agent titles it ("shell · mvn verify"). */
  title?: string;
}

/**
 * How a request closed without this page's answer: another session
 * answered it, or nobody did in time (or the run ended) and it was denied.
 */
export type LivePermissionClosure = "answered" | "denied";

/**
 * What became of an approval this page sent, as the agent reports the
 * action: it runs (or ran), it failed (an action that errs, or a request
 * that had closed before the approval arrived), or no word came in time.
 */
export type LiveApprovalOutcome = "ran" | "failed" | "unconfirmed";

/**
 * Why the page cannot approve the agent's requests while the session is
 * enabled: the connection is gone and the re-dials are spent ("lost"), or an
 * ask of the agent went unanswered and the harness denies its next asks
 * without offering them until a page attaches again ("denying"). Both end
 * with `reconnect`. When the Hub refuses this user the session
 * ("refused"), reconnecting cannot help.
 */
export type LiveSessionProblem = "lost" | "denying" | "refused";

/**
 * An ask of the agent this page holds. Its handler stays unsettled until
 * this page approves it or the ask closes elsewhere: the session answers
 * an ask as soon as its handler settles, so settling it any other way
 * would deny the request (or cancel the question) for every viewer. When
 * the connection closes the asks are dropped unsettled, so nothing is sent.
 */
interface HeldAsk {
  /** Answers with allow_once; only a request that has the option is shown. */
  approve?: () => void;
  /** Lets the handler go once the ask closed elsewhere (nothing is sent). */
  release: () => void;
}

/** An ask handler that never settles: the page does not answer the ask. */
const unanswered = <T>() => new Promise<T>(() => undefined);

const isRefused = (error: unknown) =>
  axios.isAxiosError(error) &&
  (error.response?.status === 401 || error.response?.status === 403);

/** The cancel an ask closes with when it timed out or the run ended. */
const isCancel = (result: unknown) => {
  const closed = result as
    | (Partial<PermissionOutcome> & { action?: string })
    | undefined;
  return (
    closed?.outcome?.outcome === "cancelled" || closed?.action === "cancel"
  );
};

/**
 * A permission request of one of the agent runs the page attaches to. ACP
 * ids repeat across agent runs (each harness counts from `kperm-1`), so
 * `key` names it among every session's requests.
 */
export interface LiveSessionRequest extends LivePermissionRequest {
  /** The agent run whose session holds it. */
  agentRun: string;
  key: string;
}

/** What one agent run's session shows the page. */
export interface LiveSessionState {
  agentRun: string;
  /** Why the page cannot approve this agent run's requests. */
  problem?: LiveSessionProblem;
  /** A reconnect of this session is under way. */
  isReconnecting: boolean;
  /** A request of this session is pending. */
  hasRequest: boolean;
  /** The agent asked a question the page holds and does not answer. */
  hasQuestion: boolean;
}

/** The `key` of the request `id` of an agent run's session. */
export const liveRequestKey = (agentRun: string, id: string) =>
  JSON.stringify([agentRun, id]);

/** A session the page keeps open: the reconnect it was started for, its asks, and how it ends. */
interface OpenSession {
  generation: number;
  held: Map<string, HeldAsk>;
  stop: () => void;
}

/** One value per agent run, or none: a record entry set or taken out. */
const withEntry = <T>(
  record: Record<string, T>,
  name: string,
  value: T | undefined
) => {
  const next = { ...record };
  if (value === undefined) delete next[name];
  else next[name] = value;
  return next;
};

/**
 * The live ACP sessions of the given agent runs, for approving their
 * permission requests while they run. The page attaches to each agent
 * run's session through the Hub (a fresh nonce per dial) and holds every
 * permission request the harness offers it, including one that was pending
 * before the page attached (the harness replays it). Each session opens
 * and closes on its own: an agent run that joins the list, or leaves it,
 * leaves the other sessions as they are. `pending` is the oldest request
 * the page received across the sessions, with an allow_once option;
 * `approve` answers the request of that `key` with that option and says
 * whether it was sent, and `onApproved` reports what the agent then did
 * with the action.
 *
 * The page never answers anything else: the agent's questions and requests
 * it does not show stay open until they close elsewhere. In each session,
 * a dropped connection is dialed again after 2 s, then 4, 8, 16 and 32 s
 * for further drops within 10 minutes, and the agent runs are read again
 * so a run that ended stops the dialing (callers pass only running agent
 * runs whose `acpReady` is true). After that the session is lost until
 * `reconnect`. When the Hub refuses the nonce, it dials no more.
 */
export const useAcpSessions = (
  agentRunNames: readonly string[],
  {
    onClosedElsewhere,
    onApproved,
  }: {
    /** A request this page could approve closed without its answer. */
    onClosedElsewhere?: (closure: LivePermissionClosure) => void;
    /** What became of an approval `approve` sent. */
    onApproved?: (outcome: LiveApprovalOutcome) => void;
  } = {}
) => {
  const queryClient = useQueryClient();
  const names = [...new Set(agentRunNames)];
  // The requests and questions, oldest first, each with the agent run it
  // belongs to: an agent run the page left never shows one.
  const [requests, setRequests] = useState<
    (LivePermissionRequest & { run: string })[]
  >([]);
  const [questions, setQuestions] = useState<{ run: string; id: string }[]>([]);
  // Each attached session's state, by agent run.
  const [connections, setConnections] = useState<
    Record<string, { problem?: LiveSessionProblem }>
  >({});
  // A reconnect the person asked for, and what it answers, until it attaches.
  const [reconnecting, setReconnecting] = useState<
    Record<string, LiveSessionProblem>
  >({});
  const [generations, setGenerations] = useState<Record<string, number>>({});
  const sessions = useRef(new Map<string, OpenSession>());
  const listeners = useRef({ onClosedElsewhere, onApproved });
  useEffect(() => {
    listeners.current = { onClosedElsewhere, onApproved };
  });

  /** Attaches to one agent run's session; `stop` closes it and sends nothing. */
  const open = useCallback(
    (name: string): Omit<OpenSession, "generation"> => {
      const held = new Map<string, HeldAsk>();
      let isStopped = false;
      let session: AcpSession | undefined;
      let nextDial: ReturnType<typeof setTimeout> | undefined;
      let drops: number[] = [];
      // Approvals sent, by tool call, until the agent says what became of them.
      const awaiting = new Map<string, ReturnType<typeof setTimeout>>();

      const setConnection = (value?: { problem?: LiveSessionProblem }) =>
        setConnections((current) => withEntry(current, name, value));
      const endReconnect = () =>
        setReconnecting((current) => withEntry(current, name, undefined));
      const forget = (id: string) => {
        held.delete(id);
        const isOther = (ask: { run: string; id: string }) =>
          ask.run !== name || ask.id !== id;
        setRequests((current) => current.filter(isOther));
        setQuestions((current) => current.filter(isOther));
      };
      // The connection is gone: what it held can no longer be answered.
      const forgetAll = () => {
        held.clear();
        setRequests((current) => current.filter(({ run }) => run !== name));
        setQuestions((current) => current.filter(({ run }) => run !== name));
      };
      const report = (toolCallId: string, outcome: LiveApprovalOutcome) => {
        clearTimeout(awaiting.get(toolCallId));
        awaiting.delete(toolCallId);
        listeners.current.onApproved?.(outcome);
      };
      // The agent reports the action under the request's tool call id.
      const awaitAction = (toolCallId?: string) => {
        if (toolCallId == null) {
          listeners.current.onApproved?.("unconfirmed");
          return;
        }
        awaiting.set(
          toolCallId,
          setTimeout(() => report(toolCallId, "unconfirmed"), CONFIRM_MS)
        );
      };
      const giveUp = (problem: LiveSessionProblem) => {
        setConnection({ problem });
        endReconnect();
      };
      // An ask offered: the harness forwards the agent's asks again.
      const offered = () =>
        setConnections((current) =>
          current[name]?.problem === "denying"
            ? withEntry(current, name, {})
            : current
        );

      const callbacks: AcpSessionCallbacks = {
        onPermissionRequest: (request) => {
          if (isStopped) return unanswered();
          offered();
          return new Promise<PermissionOutcome>((resolve) => {
            const optionId = request.options.find(
              (option) => option.kind === "allow_once"
            )?.optionId;
            const toolCallId = request.toolCall?.toolCallId;
            held.set(request.id, {
              approve:
                optionId != null
                  ? () => {
                      resolve({ outcome: { outcome: "selected", optionId } });
                      awaitAction(toolCallId);
                    }
                  : undefined,
              release: () => resolve({ outcome: { outcome: "cancelled" } }),
            });
            if (optionId != null) {
              setRequests((current) => [
                ...current,
                { run: name, id: request.id, title: request.toolCall?.title },
              ]);
            }
          });
        },
        onElicitation: (request) => {
          if (isStopped) return unanswered();
          offered();
          return new Promise((resolve) => {
            held.set(request.id, {
              release: () => resolve({ action: "cancel" }),
            });
            setQuestions((current) => [
              ...current,
              { run: name, id: request.id },
            ]);
          });
        },
        onAskResolved: (id, result) => {
          const ask = held.get(id);
          if (ask == null) return;
          // Closed elsewhere: the session sends nothing for it, and settling
          // the handler lets the session forget it.
          ask.release();
          forget(id);
          const isDenied = isCancel(result);
          if (isDenied) {
            // An ask that timed out: the harness now denies the agent's next
            // asks without offering them, until a page attaches again.
            setConnection({ problem: "denying" });
          }
          // Only a request this page could approve is reported.
          if (ask.approve == null) return;
          listeners.current.onClosedElsewhere?.(
            isDenied ? "denied" : "answered"
          );
        },
        onUpdate: (update) => {
          const { toolCallId, status } = update;
          if (
            update.sessionUpdate !== "tool_call_update" ||
            typeof toolCallId !== "string" ||
            !awaiting.has(toolCallId)
          ) {
            return;
          }
          if (status === "in_progress" || status === "completed") {
            report(toolCallId, "ran");
          } else if (status === "failed") {
            report(toolCallId, "failed");
          }
        },
      };

      const drop = () => {
        forgetAll();
        // No word can come for an approval of this connection any more.
        awaiting.forEach((_, toolCallId) => report(toolCallId, "unconfirmed"));
        const now = Date.now();
        drops = [...drops.filter((at) => now - at < DROP_WINDOW_MS), now];
        // The run may have ended: read it again, so its phase stops the dialing.
        void queryClient.invalidateQueries({
          queryKey: agenticKeys.group("agentRunObservability"),
        });
        if (drops.length > MAX_DROPS) {
          giveUp("lost");
          return;
        }
        setConnection(undefined);
        nextDial = setTimeout(
          () => void dial(),
          REDIAL_DELAY_MS * 2 ** (drops.length - 1)
        );
      };

      const dial = async () => {
        try {
          // A Hub without nonces is dialed without one.
          const nonce = await mintAcpNonce(name);
          if (isStopped) return;
          const connected = await AcpSession.connect({
            url: getAgenticAcpUrl(name, nonce ?? undefined),
            callbacks,
          });
          if (isStopped) {
            void connected.close();
            return;
          }
          session = connected;
          setConnection({});
          endReconnect();
          connected.onClosed(() => {
            session = undefined;
            if (!isStopped) drop();
          });
        } catch (error) {
          if (isStopped) return;
          if (isRefused(error)) giveUp("refused");
          else drop();
        }
      };

      // A tick later: a mount undone at once (React's StrictMode) mints no nonce.
      nextDial = setTimeout(() => void dial(), 0);
      return {
        held,
        stop: () => {
          isStopped = true;
          clearTimeout(nextDial);
          awaiting.forEach((timer) => clearTimeout(timer));
          void session?.close();
          forgetAll();
          setConnection(undefined);
        },
      };
    },
    // The setters never change; the exhaustive-deps lint rule asks for them.
    [queryClient, setRequests, setQuestions, setConnections, setReconnecting]
  );

  // The sessions to keep open: each agent run, with the reconnect it is on.
  const wanted = JSON.stringify(
    names.map((name) => [name, generations[name] ?? 0])
  );
  useEffect(() => {
    const target = new Map<string, number>(JSON.parse(wanted));
    sessions.current.forEach((session, name) => {
      if (target.get(name) !== session.generation) {
        sessions.current.delete(name);
        session.stop();
        // An agent run that left forgets its reconnect: back, it starts anew.
        if (!target.has(name)) {
          setReconnecting((current) => withEntry(current, name, undefined));
          setGenerations((current) => withEntry(current, name, undefined));
        }
      }
    });
    target.forEach((generation, name) => {
      if (!sessions.current.has(name)) {
        sessions.current.set(name, { generation, ...open(name) });
      }
    });
  }, [wanted, open]);
  // The page leaves: every session closes.
  useEffect(() => {
    const opened = sessions.current;
    return () => {
      const closing = [...opened.values()];
      opened.clear();
      closing.forEach((session) => session.stop());
    };
  }, []);

  /** Answers the request of `key` with allow_once; false when it is gone (nothing sent). */
  const approve = useCallback(
    (key: string) => {
      for (const [name, session] of sessions.current) {
        for (const [id, ask] of session.held) {
          if (liveRequestKey(name, id) !== key) continue;
          if (ask.approve == null) return false;
          session.held.delete(id);
          setRequests((current) =>
            current.filter(
              (request) => request.run !== name || request.id !== id
            )
          );
          ask.approve();
          return true;
        }
      }
      return false;
    },
    [setRequests]
  );

  const states: LiveSessionState[] = names.map((name) => ({
    agentRun: name,
    problem: reconnecting[name] ?? connections[name]?.problem,
    isReconnecting: reconnecting[name] != null,
    hasRequest: requests.some(({ run }) => run === name),
    hasQuestion: questions.some(({ run }) => run === name),
  }));

  /** Closes the agent run's connection and attaches again, with a fresh re-dial budget. */
  const reconnect = (name: string) => {
    const problem = states.find((state) => state.agentRun === name)?.problem;
    if (problem == null) return;
    setReconnecting((current) => withEntry(current, name, problem));
    setGenerations((current) => ({
      ...current,
      [name]: (current[name] ?? 0) + 1,
    }));
  };

  const approvable = requests
    .filter(({ run }) => names.includes(run))
    .map(
      ({ run, id, title }): LiveSessionRequest => ({
        agentRun: run,
        key: liveRequestKey(run, id),
        id,
        title,
      })
    );

  return {
    /** The oldest request the page can approve, across the sessions. */
    pending: approvable[0],
    /** Every request the page can approve, across the sessions, oldest first. */
    requests: approvable,
    approve,
    /** Each session's state, in the order of `agentRunNames`. */
    states,
    reconnect,
  };
};
