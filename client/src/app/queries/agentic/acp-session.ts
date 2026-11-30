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
 * The live ACP session of one agent run, for approving its permission
 * requests while it runs. While `enabled`, the page attaches to the run's
 * session through the Hub (a fresh nonce per dial) and holds every
 * permission request the harness offers it, including one that was
 * pending before the page attached (the harness replays it). `pending` is
 * the oldest request with an allow_once option; `approve` answers it with
 * that option and says whether it was sent, and `onApproved` reports what
 * the agent then did with the action.
 *
 * The page never answers anything else: the agent's questions and requests
 * it does not show stay open until they close elsewhere. A dropped
 * connection is dialed again after 2 s, then 4, 8, 16 and 32 s for further
 * drops within 10 minutes, and the agent runs are read again so a run that
 * ended stops the dialing (callers enable the session only for a running
 * agent run whose `acpReady` is true). After that the session is lost until
 * `reconnect`. When the Hub refuses the nonce, it dials no more.
 */
export const useAcpSession = (
  agentRunName: string | undefined,
  {
    enabled,
    onClosedElsewhere,
    onApproved,
  }: {
    enabled: boolean;
    /** A request this page showed closed without its answer. */
    onClosedElsewhere?: (closure: LivePermissionClosure) => void;
    /** What became of an approval `approve` sent. */
    onApproved?: (outcome: LiveApprovalOutcome) => void;
  }
) => {
  const queryClient = useQueryClient();
  const isOn = enabled && agentRunName != null;
  // The requests and the connection's state, each with the agent run they
  // belong to: after a switch the previous run's never show.
  const [requests, setRequests] = useState<
    (LivePermissionRequest & { run: string })[]
  >([]);
  const [connection, setConnection] = useState<{
    run: string;
    problem?: LiveSessionProblem;
  }>();
  // A reconnect the person asked for, and what it answers, until it attaches;
  // with its agent run, so the next run never shows it.
  const [reconnecting, setReconnecting] = useState<{
    run: string;
    problem: LiveSessionProblem;
  }>();
  const [generation, setGeneration] = useState(0);
  // The asks of the current connection, by ACP id.
  const asks = useRef(new Map<string, HeldAsk>());
  const listeners = useRef({ onClosedElsewhere, onApproved });
  useEffect(() => {
    listeners.current = { onClosedElsewhere, onApproved };
  });

  useEffect(() => {
    if (!enabled || agentRunName == null) return;
    const name = agentRunName;
    const held = new Map<string, HeldAsk>();
    asks.current = held;
    let isStopped = false;
    let session: AcpSession | undefined;
    let nextDial: ReturnType<typeof setTimeout> | undefined;
    let drops: number[] = [];
    // Approvals sent, by tool call, until the agent says what became of them.
    const awaiting = new Map<string, ReturnType<typeof setTimeout>>();

    const forget = (id: string) => {
      held.delete(id);
      setRequests((current) => current.filter((request) => request.id !== id));
    };
    // The connection is gone: what it held can no longer be answered.
    const forgetAll = () => {
      held.clear();
      setRequests([]);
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
      setConnection({ run: name, problem });
      setReconnecting(undefined);
    };
    // An ask offered: the harness forwards the agent's asks again.
    const offered = () =>
      setConnection((current) =>
        current?.problem === "denying" ? { run: name } : current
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
          setConnection({ run: name, problem: "denying" });
        }
        // Only a request this page showed is reported.
        if (ask.approve == null) return;
        listeners.current.onClosedElsewhere?.(isDenied ? "denied" : "answered");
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
        setConnection({ run: name });
        setReconnecting(undefined);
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
    return () => {
      isStopped = true;
      clearTimeout(nextDial);
      awaiting.forEach((timer) => clearTimeout(timer));
      void session?.close();
      forgetAll();
      setConnection(undefined);
    };
  }, [agentRunName, enabled, queryClient, generation]);

  /** Answers the request with allow_once; false when it is gone (nothing sent). */
  const approve = useCallback((id: string) => {
    const ask = asks.current.get(id);
    if (ask?.approve == null) return false;
    asks.current.delete(id);
    setRequests((current) => current.filter((request) => request.id !== id));
    ask.approve();
    return true;
  }, []);

  const current =
    isOn && connection?.run === agentRunName ? connection : undefined;
  const currentReconnect =
    isOn && reconnecting?.run === agentRunName ? reconnecting : undefined;
  const problem = currentReconnect?.problem ?? current?.problem;

  /** Closes the connection and attaches again, with a fresh re-dial budget. */
  const reconnect = useCallback(() => {
    if (problem == null || agentRunName == null) return;
    setReconnecting({ run: agentRunName, problem });
    setGeneration((value) => value + 1);
  }, [problem, agentRunName]);

  const oldest = isOn
    ? requests.find((request) => request.run === agentRunName)
    : undefined;

  return {
    /** The oldest request this page can approve. */
    pending:
      oldest != null ? { id: oldest.id, title: oldest.title } : undefined,
    approve,
    /** Why the page cannot approve the agent's requests, while enabled. */
    problem,
    /** A reconnect is under way. */
    isReconnecting: currentReconnect != null,
    reconnect,
  };
};
