import {
  AgentRunLogChunk,
  AgentRunRecordingStatus,
  RunStatus,
  StageAgentRun,
} from "@app/agentic";
import type { AgentRun } from "@app/api/agentic/contract";
import {
  agenticError,
  recordedUpdate,
  stubAgentic,
} from "@app/test-config/agentic-stubs";
import { withCapabilities } from "@app/test-config/capabilities";
import { act, renderHook, waitFor } from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import {
  AgentRunLogState,
  AgentRunTranscriptState,
  agentRunPollInterval,
  appendLogChunk,
  appendTranscriptChunk,
  useAgentRunLogs,
  useFetchAgentRunResource,
  useFetchAgentRunTranscript,
  useFetchPlanRunAgentRuns,
  useFetchStageAgentRuns,
} from "./observability";

/** One container's log. */
const useAgentRunLog = (
  name: string | undefined,
  container: string,
  phase: Parameters<typeof useAgentRunLogs>[2]
) => useAgentRunLogs(name, [container], phase)[0];

/** A recorded transcript line: an ACP `session/update` at `t`. */
const recorded = (
  update: Record<string, unknown>,
  t = "2026-11-17T09:00:00Z"
) => recordedUpdate(update, t);

/** A log server over `logs` (by container) that records the offsets asked for. */
const serveLogs = (logs: Record<string, string>, complete = false) => {
  const requests: { container: string; offset: number }[] = [];
  stubAgentic(server, {
    agentRunLogs: ({ container, offset }) => {
      requests.push({ container, offset });
      const text = logs[container];
      // A container without a log answers 404.
      if (text == null) return {};
      return {
        [container]: { text, source: complete ? "saved" : "live", complete },
      };
    },
  });
  return requests;
};

describe("agentRunPollInterval", () => {
  it.each([
    ["Running", "stream", false, 3000],
    ["Running", "summary", false, 5000],
    ["Pending", "summary", false, 5000],
    ["AwaitingApproval", "stream", false, 30000],
    ["AwaitingApproval", "summary", false, 30000],
    // Terminal: one more fetch until the read in a terminal phase is done.
    ["Succeeded", "stream", false, 3000],
    ["Failed", "summary", false, 5000],
    ["Succeeded", "stream", true, false],
    ["Failed", "summary", true, false],
    [undefined, "stream", false, false],
  ] as const)("%s, %s, settled %s: %s", (phase, cadence, settled, expected) => {
    expect(agentRunPollInterval(phase, cadence, settled)).toBe(expected);
  });
});

describe("appendLogChunk", () => {
  const chunk = (text: string, nextOffset: number): AgentRunLogChunk => ({
    container: "agent",
    source: "live",
    offset: 0,
    nextOffset,
    text,
    complete: false,
  });
  const empty: AgentRunLogState = {
    lines: [],
    partial: "",
    nextOffset: 0,
    complete: false,
  };

  it("keeps the lines held and carries a partial last line", () => {
    const first = appendLogChunk(empty, chunk("one\ntwo\nthr", 11));
    expect(first).toMatchObject({
      lines: ["one", "two"],
      partial: "thr",
      nextOffset: 11,
    });
    const second = appendLogChunk(first, chunk("ee\nfour\n", 19));
    expect(second).toMatchObject({
      lines: ["one", "two", "three", "four"],
      partial: "",
    });
    expect(second.lines[0]).toBe(first.lines[0]);
  });

  it("keeps the same lines array when no line was completed", () => {
    const first = appendLogChunk(empty, chunk("one\n", 4));
    expect(appendLogChunk(first, chunk("tw", 6)).lines).toBe(first.lines);
    expect(appendLogChunk(first, chunk("", 4)).lines).toBe(first.lines);
  });
});

describe("appendTranscriptChunk", () => {
  const empty: AgentRunTranscriptState = {
    lines: [],
    nextOffset: 0,
    transcript: { status: "none", entries: [] },
  };
  const notice = (message: string) =>
    recorded({
      sessionUpdate: "status_message",
      status: { type: "notice", message },
    });

  it("adds the lines read and folds the whole list", () => {
    const first = appendTranscriptChunk(empty, {
      status: "recording",
      lines: [notice("one")],
      nextOffset: 1,
    });
    const second = appendTranscriptChunk(first, {
      status: "recording",
      lines: [notice("two")],
      nextOffset: 2,
    });
    expect(second.lines).toEqual([notice("one"), notice("two")]);
    expect(second.nextOffset).toBe(2);
    expect(second.transcript.entries).toMatchObject([
      { id: "0", text: "one" },
      { id: "1", text: "two" },
    ]);
  });

  it("keeps the entries held when no line came, with the new status", () => {
    const first = appendTranscriptChunk(empty, {
      status: "recording",
      lines: [notice("one")],
      nextOffset: 1,
    });
    const second = appendTranscriptChunk(first, {
      status: "incomplete",
      lines: [],
      nextOffset: 1,
    });
    expect(second.lines).toBe(first.lines);
    expect(second.transcript.entries).toBe(first.transcript.entries);
    expect(second.transcript.status).toBe("incomplete");
  });

  it("drops the lines held once the run is skipped", () => {
    const first = appendTranscriptChunk(empty, {
      status: "recording",
      lines: [notice("one")],
      nextOffset: 1,
    });
    expect(
      appendTranscriptChunk(first, {
        status: "skipped",
        skipReason: "approve mode",
        lines: [],
        nextOffset: 1,
      })
    ).toEqual({
      lines: [],
      nextOffset: 0,
      transcript: {
        status: "skipped",
        skipReason: "approve mode",
        entries: [],
      },
    });
  });
});

describe("useAgentRunLog", () => {
  it("appends only the new text on every fetch", async () => {
    const logs = { agent: "one\ntwo\n" };
    const requests = serveLogs(logs);
    const { result } = renderHook(() =>
      useAgentRunLog("run-1-migrate", "agent", "Running")
    );
    await waitFor(() => expect(result.current.lines).toEqual(["one", "two"]));
    expect(result.current).toMatchObject({
      source: "live",
      complete: false,
      isLoading: false,
    });
    expect(result.current.lastUpdatedAt).toEqual(expect.any(Number));

    logs.agent += "three\nfour (partial";
    await act(() => result.current.refetch());
    await waitFor(() =>
      expect(result.current.lines).toEqual([
        "one",
        "two",
        "three",
        "four (partial",
      ])
    );
    const held = result.current.lines;
    logs.agent += ")\n";
    await act(() => result.current.refetch());
    await waitFor(() =>
      expect(result.current.lines).toEqual([
        "one",
        "two",
        "three",
        "four (partial)",
      ])
    );
    // The lines read before stay the same strings.
    expect(result.current.lines[0]).toBe(held[0]);
    expect(requests.map((request) => request.offset)).toEqual([0, 8, 27]);
  });

  it("appends a chunk once when Try again overlaps a read in flight", async () => {
    const logs = { agent: "one\ntwo\n" };
    const requests: number[] = [];
    stubAgentic(server, {
      agentRunLogs: async ({ offset }) => {
        requests.push(offset);
        const text = logs.agent;
        // The second read is slow, so Try again starts while it is in flight.
        if (requests.length === 2) {
          await new Promise((resolve) => setTimeout(resolve, 200));
        }
        return { agent: { text } };
      },
    });
    const { result } = renderHook(() =>
      useAgentRunLog("run-1-migrate", "agent", "Running")
    );
    await waitFor(() => expect(result.current.lines).toEqual(["one", "two"]));

    logs.agent += "three\n";
    act(() => {
      result.current.refetch();
    });
    await waitFor(() => expect(requests).toEqual([0, 8]));
    await act(() => result.current.refetch());
    await waitFor(() =>
      expect(result.current.lines).toEqual(["one", "two", "three"])
    );
    // Wait past the slow read: its answer is not appended as well.
    await act(() => new Promise((resolve) => setTimeout(resolve, 300)));
    expect(result.current.lines).toEqual(["one", "two", "three"]);
    expect(requests).toEqual([0, 8, 8]);

    await act(() => result.current.refetch());
    await waitFor(() => expect(requests).toEqual([0, 8, 8, 14]));
    expect(result.current.lines).toEqual(["one", "two", "three"]);
  });

  it("starts a new log when the container changes", async () => {
    const requests = serveLogs({
      agent: "agent line\n",
      "skill-loader": "3 skill(s) valid\n",
    });
    const { result, rerender } = renderHook(
      ({ container }) => useAgentRunLog("run-1-migrate", container, "Running"),
      { initialProps: { container: "agent" } }
    );
    await waitFor(() => expect(result.current.lines).toEqual(["agent line"]));
    rerender({ container: "skill-loader" });
    await waitFor(() =>
      expect(result.current.lines).toEqual(["3 skill(s) valid"])
    );
    expect(requests).toEqual([
      { container: "agent", offset: 0 },
      { container: "skill-loader", offset: 0 },
    ]);
  });

  it("returns the logs of several containers in the order asked", async () => {
    serveLogs({ agent: "agent line\n", "skill-loader": "3 skill(s) valid\n" });
    const { result } = renderHook(() =>
      useAgentRunLogs("run-1-migrate", ["skill-loader", "agent"], "Running")
    );
    await waitFor(() =>
      expect(result.current.map((log) => log.lines)).toEqual([
        ["3 skill(s) valid"],
        ["agent line"],
      ])
    );
    expect(result.current.map((log) => log.container)).toEqual([
      "skill-loader",
      "agent",
    ]);
  });

  it("reports a complete saved log and errors such as an unknown container", async () => {
    serveLogs({ agent: "done\n" }, true);
    const { result } = renderHook(() =>
      useAgentRunLog("run-1-migrate", "agent", "Succeeded")
    );
    await waitFor(() => expect(result.current.complete).toBe(true));
    expect(result.current.source).toBe("saved");

    const missing = renderHook(() =>
      useAgentRunLog("run-1-migrate", "sidecar", "Succeeded")
    );
    await waitFor(() => expect(missing.result.current.error).toBeTruthy());
    expect(missing.result.current.isNotFound).toBe(true);
    expect(missing.result.current.lines).toEqual([]);
  });

  it("reads no log or transcript while the server serves neither", async () => {
    withCapabilities({ agentRunLogs: false, agentRunTranscript: false });
    const requests = serveLogs({ agent: "x\n" });
    const transcripts: string[] = [];
    stubAgentic(server, {
      agentRunTranscripts: ({ name }) => {
        transcripts.push(name);
        return { status: "recording", lines: [] };
      },
    });
    const log = renderHook(() =>
      useAgentRunLog("run-1-migrate", "agent", "Running")
    );
    const transcript = renderHook(() =>
      useFetchAgentRunTranscript("run-1-migrate", "Running")
    );
    expect(log.result.current).toMatchObject({
      isUnavailable: true,
      isLoading: false,
      isNotFound: false,
      error: null,
      lines: [],
    });
    expect(transcript.result.current).toMatchObject({
      isUnavailable: true,
      isLoading: false,
      transcript: undefined,
    });
    expect(transcript.result.current.fetchError).toBeNull();
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(requests).toEqual([]);
    expect(transcripts).toEqual([]);
  });

  it("does not fetch without a name or container", () => {
    const requests = serveLogs({ agent: "x\n" });
    const { result } = renderHook(() =>
      useAgentRunLog(undefined, "agent", "Running")
    );
    expect(result.current.isLoading).toBe(false);
    renderHook(() => useAgentRunLogs("run-1-migrate", [], "Running"));
    expect(requests).toEqual([]);
  });
});

describe("summary and transcript hooks", () => {
  it("fetch the plan run's agent runs and a transcript", async () => {
    stubAgentic(server, {
      stageAgentRuns: [
        {
          name: "run-1-migrate",
          runId: "1",
          stageId: "2",
          phase: "Running",
          containers: ["skill-loader", "agent"],
        },
      ],
      // Only the agent run asked for has a transcript.
      agentRunTranscripts: ({ name }) =>
        name !== "run-1-migrate"
          ? agenticError(404)
          : {
              status: "recording",
              lines: [
                recorded({
                  sessionUpdate: "status_message",
                  status: { type: "notice", message: "Hi" },
                }),
              ],
            },
    });
    const runs = renderHook(() => useFetchPlanRunAgentRuns("1", "Running"));
    await waitFor(() => expect(runs.result.current.agentRuns).toHaveLength(1));
    const transcript = renderHook(() =>
      useFetchAgentRunTranscript("run-1-migrate", "Running")
    );
    await waitFor(() =>
      expect(transcript.result.current.transcript?.entries).toHaveLength(1)
    );
    expect(transcript.result.current.transcript?.status).toBe("recording");
  });

  it("lists one stage's agent runs, one per application, in the run's order", async () => {
    const agentRun = (
      stageId: string,
      id: number,
      phase: RunStatus
    ): StageAgentRun => ({
      name: `run-1-${stageId}-app-${id}`,
      runId: "1",
      stageId,
      application: { id, name: `App ${id}` },
      phase,
      containers: ["skill-loader", "agent"],
    });
    stubAgentic(server, {
      stageAgentRuns: [
        agentRun("1", 3, "Succeeded"),
        agentRun("1", 8, "Succeeded"),
        agentRun("2", 3, "Failed"),
        agentRun("2", 8, "Succeeded"),
      ],
    });
    const { result } = renderHook(() =>
      useFetchStageAgentRuns("1", "2", "Failed")
    );
    await waitFor(() => expect(result.current.agentRuns).toHaveLength(2));
    expect(
      result.current.agentRuns.map((run) => [run.stageId, run.application?.id])
    ).toEqual([
      ["2", 3],
      ["2", 8],
    ]);
    // The plan run hook still lists every agent run.
    const all = renderHook(() => useFetchPlanRunAgentRuns("1", "Failed"));
    await waitFor(() => expect(all.result.current.agentRuns).toHaveLength(4));
  });

  it("lists no agent runs for an absent stage", () => {
    const { result } = renderHook(() =>
      useFetchStageAgentRuns(undefined, undefined, undefined)
    );
    expect(result.current.agentRuns).toEqual([]);
  });

  it("tells a missing plan run apart", async () => {
    stubAgentic(server, {
      // Only the plan run asked for is missing.
      stageAgentRuns: ({ runId }) =>
        runId === "9" ? agenticError(404, "Plan run not found.") : [],
    });
    const { result } = renderHook(() =>
      useFetchPlanRunAgentRuns("9", "Running")
    );
    await waitFor(() => expect(result.current.isNotFound).toBe(true));
    expect(result.current.agentRuns).toEqual([]);
  });
});

/** Advance the fake clock a second at a time, letting each fetch settle. */
const advance = async (ms: number) => {
  for (let elapsed = 0; elapsed < ms; elapsed += 1000) {
    await act(async () => {
      await jest.advanceTimersByTimeAsync(1000);
    });
  }
};

const agentRun = (phase: StageAgentRun["phase"]): StageAgentRun => ({
  name: "run-1-migrate",
  runId: "1",
  stageId: "2",
  phase,
  containers: ["skill-loader", "agent"],
});

describe("polling", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  /** A transcript server answering with each status in turn (the last one stays). */
  const serveTranscript = (
    statuses: AgentRunRecordingStatus[],
    failFrom?: number
  ) => {
    let requests = 0;
    stubAgentic(server, {
      agentRunTranscripts: () => {
        requests += 1;
        if (failFrom != null && requests >= failFrom) {
          return agenticError(403, "Forbidden");
        }
        const status = statuses[Math.min(requests, statuses.length) - 1];
        return { status };
      },
    });
    return () => requests;
  };

  it("polls a recording transcript every 3 s and stops once it is skipped", async () => {
    const requests = serveTranscript(["recording", "recording", "skipped"]);
    const { result } = renderHook(() =>
      useFetchAgentRunTranscript("run-1-migrate", "Running")
    );
    await waitFor(() =>
      expect(result.current.transcript?.status).toBe("recording")
    );
    expect(requests()).toBe(1);

    await advance(3000);
    expect(requests()).toBe(2);
    await advance(3000);
    expect(requests()).toBe(3);
    expect(result.current.transcript?.status).toBe("skipped");

    await advance(15000);
    expect(requests()).toBe(3);
  });

  it("never polls a skipped transcript, even while the stage runs", async () => {
    const requests = serveTranscript(["skipped"]);
    const { result } = renderHook(() =>
      useFetchAgentRunTranscript("run-1-migrate", "Running")
    );
    await waitFor(() =>
      expect(result.current.transcript?.status).toBe("skipped")
    );
    await advance(15000);
    expect(requests()).toBe(1);
  });

  it("keeps polling an incomplete transcript while the stage runs, as the hub resumes recording after a restart", async () => {
    const requests = serveTranscript(["recording", "incomplete", "recording"]);
    const { result } = renderHook(() =>
      useFetchAgentRunTranscript("run-1-migrate", "Running")
    );
    await waitFor(() =>
      expect(result.current.transcript?.status).toBe("recording")
    );
    await advance(3000);
    expect(result.current.transcript?.status).toBe("incomplete");
    await advance(3000);
    expect(requests()).toBe(3);
    expect(result.current.transcript?.status).toBe("recording");
  });

  it.each(["complete", "incomplete"] as const)(
    "polls a %s transcript while the stage runs, and reads it once after it ends",
    async (status) => {
      const requests = serveTranscript([status]);
      const { result, rerender } = renderHook(
        ({ phase }: { phase: RunStatus }) =>
          useFetchAgentRunTranscript("run-1-migrate", phase),
        { initialProps: { phase: "Running" as RunStatus } }
      );
      await waitFor(() =>
        expect(result.current.transcript?.status).toBe(status)
      );
      await advance(3000);
      expect(requests()).toBe(2);

      rerender({ phase: "Succeeded" });
      await advance(3000);
      expect(requests()).toBe(3);
      await advance(15000);
      expect(requests()).toBe(3);
    }
  );

  it("stops polling on an error and polls again after Try again", async () => {
    // The query logs its failure.
    const consoleError = jest
      .spyOn(console, "error")
      .mockImplementation(() => {});
    const requests = serveTranscript(["recording"], 2);
    const { result } = renderHook(() =>
      useFetchAgentRunTranscript("run-1-migrate", "Running")
    );
    await waitFor(() => expect(result.current.transcript).toBeDefined());
    await advance(3000);
    await waitFor(() => expect(result.current.fetchError).not.toBeNull());
    expect(requests()).toBe(2);
    // The data read before the error stays.
    expect(result.current.transcript?.status).toBe("recording");

    await advance(15000);
    expect(requests()).toBe(2);

    serveTranscript(["recording"]);
    await act(() => result.current.refetch());
    await waitFor(() => expect(result.current.fetchError).toBeNull());
    await advance(3000);
    await waitFor(() => expect(result.current.isFetching).toBe(false));
    consoleError.mockRestore();
  });

  it("keeps polling the agent runs through a Hub outage and catches up after it", async () => {
    // The query logs its failures.
    const consoleError = jest
      .spyOn(console, "error")
      .mockImplementation(() => {});
    let hub: "up" | "down" = "up";
    let phase: StageAgentRun["phase"] = "Running";
    stubAgentic(server, {
      // The run's workflow runs come from its agent runs; the Hub's list
      // of them fails while the Hub is down.
      planRuns: () => (hub === "down" ? agenticError(502) : []),
      stageAgentRuns: () => [agentRun(phase)],
    });
    const { result } = renderHook(() =>
      useFetchPlanRunAgentRuns("1", "Running")
    );
    await waitFor(() => expect(result.current.agentRuns).toHaveLength(1));

    hub = "down";
    await advance(7000);
    await waitFor(() => expect(result.current.fetchError).not.toBeNull());
    // What was read stays.
    expect(result.current.agentRuns[0].phase).toBe("Running");

    hub = "up";
    phase = "Succeeded";
    await advance(6000);
    await waitFor(() => expect(result.current.fetchError).toBeNull());
    expect(result.current.agentRuns[0].phase).toBe("Succeeded");
    consoleError.mockRestore();
  });

  it("fetches the agent runs once more after the run turns terminal, then stops", async () => {
    let phase: StageAgentRun["phase"] = "Running";
    let requests = 0;
    stubAgentic(server, {
      stageAgentRuns: () => {
        requests += 1;
        return [agentRun(phase)];
      },
    });
    const { result, rerender } = renderHook(
      ({ runPhase }) => useFetchPlanRunAgentRuns("1", runPhase),
      { initialProps: { runPhase: "Running" as "Running" | "Succeeded" } }
    );
    await waitFor(() => expect(result.current.agentRuns).toHaveLength(1));
    await advance(5000);
    expect(requests).toBe(2);

    // The plan run finished; the list still says Running until it is read again.
    rerender({ runPhase: "Succeeded" });
    phase = "Succeeded";
    await advance(5000);
    expect(requests).toBe(3);
    expect(result.current.agentRuns[0].phase).toBe("Succeeded");

    await advance(20000);
    expect(requests).toBe(3);
  });

  it("reads the agent runs at once when the run stops for approval", async () => {
    let phase: StageAgentRun["phase"] = "Running";
    let requests = 0;
    stubAgentic(server, {
      stageAgentRuns: () => {
        requests += 1;
        return [agentRun(phase)];
      },
    });
    const { result, rerender } = renderHook(
      ({ runPhase }) => useFetchPlanRunAgentRuns("1", runPhase),
      {
        initialProps: {
          runPhase: "Running" as "Running" | "AwaitingApproval",
        },
      }
    );
    await waitFor(() => expect(result.current.agentRuns).toHaveLength(1));
    expect(requests).toBe(1);

    // Without this read the next one would come 30 s later.
    phase = "AwaitingApproval";
    rerender({ runPhase: "AwaitingApproval" });
    await waitFor(() =>
      expect(result.current.agentRuns[0].phase).toBe("AwaitingApproval")
    );
    expect(requests).toBe(2);
    await advance(29000);
    expect(requests).toBe(2);
  });

  it("reads the agent runs of a finished run once, even before its phase is known", async () => {
    let requests = 0;
    stubAgentic(server, {
      stageAgentRuns: () => {
        requests += 1;
        return [agentRun("Succeeded")];
      },
    });
    // The plan run is still loading: its phase is not known yet.
    const { result, rerender } = renderHook(
      ({ runPhase }) => useFetchPlanRunAgentRuns("1", runPhase),
      { initialProps: { runPhase: undefined as "Succeeded" | undefined } }
    );
    await waitFor(() => expect(result.current.agentRuns).toHaveLength(1));
    rerender({ runPhase: "Succeeded" });
    await advance(30000);
    expect(requests).toBe(1);
  });

  it("polls a stage awaiting approval every 30 s", async () => {
    const requests = serveLogs({ agent: "one\n" });
    renderHook(() =>
      useAgentRunLog("run-1-migrate", "agent", "AwaitingApproval")
    );
    await waitFor(() => expect(requests).toHaveLength(1));
    await advance(29000);
    expect(requests).toHaveLength(1);
    await advance(1000);
    expect(requests).toHaveLength(2);
  });
});

describe("useAgentRunLog errors", () => {
  it("reports an error on the very first read", async () => {
    // The query logs its failure.
    const consoleError = jest
      .spyOn(console, "error")
      .mockImplementation(() => {});
    stubAgentic(server, { agentRunLogs: agenticError(400, "bad offset") });
    const { result } = renderHook(() =>
      useAgentRunLog("run-1-migrate", "agent", "Running")
    );
    await waitFor(() => expect(result.current.error).not.toBeNull());
    expect(result.current.lines).toEqual([]);
    expect(result.current.isNotFound).toBe(false);
    consoleError.mockRestore();
  });
});

describe("polling around a stage's start and end", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it("reads a 404 log of a live stage as not written yet and keeps polling", async () => {
    let written = false;
    const requests: number[] = [];
    stubAgentic(server, {
      agentRunLogs: ({ offset }) => {
        requests.push(offset);
        // Not written yet: a 404.
        return written ? { agent: { text: "first\n" } } : agenticError(404);
      },
    });
    const { result } = renderHook(() =>
      useAgentRunLog("run-1-migrate", "agent", "Running")
    );
    await waitFor(() => expect(result.current.lastUpdatedAt).toBeDefined());
    expect(result.current).toMatchObject({
      lines: [],
      error: null,
      isNotFound: false,
    });
    await advance(3000);
    expect(requests).toEqual([0, 0]);
    written = true;
    await advance(3000);
    expect(result.current.lines).toEqual(["first"]);
  });

  it("reads a 404 transcript as no recording, polled while the stage runs", async () => {
    let recording = false;
    let requests = 0;
    const offsets: number[] = [];
    stubAgentic(server, {
      agentRunTranscripts: ({ offset }) => {
        requests += 1;
        offsets.push(offset);
        return recording
          ? {
              status: "recording",
              lines: [
                recorded({
                  sessionUpdate: "status_message",
                  status: { type: "notice", message: "Started" },
                }),
              ],
            }
          : { status: "none" };
      },
    });
    const { result } = renderHook(() =>
      useFetchAgentRunTranscript("run-1-migrate", "Running")
    );
    await waitFor(() => expect(result.current.transcript?.status).toBe("none"));
    expect(result.current.fetchError).toBeNull();
    await advance(3000);
    expect(requests).toBe(2);
    recording = true;
    await advance(3000);
    expect(result.current.transcript?.status).toBe("recording");
    expect(result.current.transcript?.entries).toMatchObject([
      { kind: "status", text: "Started" },
    ]);
    expect(offsets).toEqual([0, 0, 0]);
  });

  it("reads a 404 transcript of a finished stage once, as no recording", async () => {
    let requests = 0;
    stubAgentic(server, {
      agentRunTranscripts: () => {
        requests += 1;
        return agenticError(404);
      },
    });
    const { result } = renderHook(() =>
      useFetchAgentRunTranscript("run-1-migrate", "Failed")
    );
    await waitFor(() => expect(result.current.transcript?.status).toBe("none"));
    expect(result.current.fetchError).toBeNull();
    await advance(15000);
    expect(requests).toBe(1);
  });

  it("reads a log once more after the stage ends, then stops, even if it never says complete", async () => {
    const requests = serveLogs({ agent: "one\n" });
    const { rerender } = renderHook(
      ({ phase }) => useAgentRunLog("run-1-migrate", "agent", phase),
      { initialProps: { phase: "Running" as "Running" | "Succeeded" } }
    );
    await waitFor(() => expect(requests).toHaveLength(1));
    await advance(3000);
    expect(requests).toHaveLength(2);

    rerender({ phase: "Succeeded" });
    await advance(3000);
    expect(requests).toHaveLength(3);
    await advance(30000);
    expect(requests).toHaveLength(3);
  });

  it("reads a transcript still marked recording once more after the stage ends, then stops", async () => {
    let requests = 0;
    stubAgentic(server, {
      agentRunTranscripts: () => {
        requests += 1;
        return { status: "recording" };
      },
    });
    const { rerender } = renderHook(
      ({ phase }) => useFetchAgentRunTranscript("run-1-migrate", phase),
      { initialProps: { phase: "Running" as "Running" | "Failed" } }
    );
    await waitFor(() => expect(requests).toBe(1));
    rerender({ phase: "Failed" });
    await advance(3000);
    expect(requests).toBe(2);
    await advance(30000);
    expect(requests).toBe(2);
  });

  it("reads the resource once more after the stage ends, then stops", async () => {
    let requests = 0;
    stubAgentic(server, {
      agentRunResources: ({ name }) => {
        if (name !== "run-1-migrate") return agenticError(404);
        requests += 1;
        // The CR still says Running (the controller lags the stage).
        return {
          apiVersion: "konveyor.io/v1alpha1",
          kind: "AgentRun",
          metadata: { name: "run-1-migrate" },
          spec: {},
          status: { phase: "Running" },
        } as AgentRun;
      },
    });
    const { rerender } = renderHook(
      ({ phase }) => useFetchAgentRunResource("run-1-migrate", phase),
      { initialProps: { phase: "Running" as "Running" | "Succeeded" } }
    );
    await waitFor(() => expect(requests).toBe(1));
    await advance(5000);
    expect(requests).toBe(2);
    rerender({ phase: "Succeeded" });
    await advance(5000);
    expect(requests).toBe(3);
    await advance(30000);
    expect(requests).toBe(3);
  });

  it("does not poll a stage that was already finished when it was opened", async () => {
    const requests = serveLogs({ agent: "one\n" });
    renderHook(() => useAgentRunLog("run-1-migrate", "agent", "Failed"));
    await waitFor(() => expect(requests).toHaveLength(1));
    await advance(30000);
    expect(requests).toHaveLength(1);
  });
});

describe("useFetchAgentRunTranscript reads incrementally", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  const lines = [
    recorded({
      sessionUpdate: "status_message",
      status: { type: "notice", message: "Hi" },
    }),
    recorded({
      sessionUpdate: "tool_call",
      toolCallId: "c1",
      title: "Read pom.xml",
      status: "pending",
    }),
    recorded({
      sessionUpdate: "tool_call_update",
      toolCallId: "c1",
      status: "completed",
    }),
    recorded({
      sessionUpdate: "agent_message_chunk",
      content: { type: "text", text: "Done." },
    }),
  ];

  /** A hub serving the recording `held()` from the line offset asked for. */
  const serve = (held: () => { lines: string[]; partial?: string }) => {
    const offsets: number[] = [];
    stubAgentic(server, {
      agentRunTranscripts: ({ offset }) => {
        offsets.push(offset);
        return { status: "recording", ...held() };
      },
    });
    return offsets;
  };

  it("reads on from the complete lines held, rereads a half line, and keeps unchanged entries", async () => {
    // The last line is still being written.
    let held = { lines: lines.slice(0, 2), partial: lines[2].slice(0, 20) };
    const offsets = serve(() => held);
    const { result } = renderHook(() =>
      useFetchAgentRunTranscript("run-1-migrate", "Running")
    );
    await waitFor(() =>
      expect(result.current.transcript?.entries).toHaveLength(2)
    );
    const first = result.current.transcript;
    expect(first?.entries[1]).toMatchObject({
      kind: "toolCall",
      status: "pending",
    });

    // The half line is now whole: read again from line 2.
    held = { lines: lines.slice(0, 3), partial: "" };
    await advance(3000);
    expect(offsets).toEqual([0, 2]);
    const second = result.current.transcript;
    expect(second?.entries[1]).toMatchObject({ status: "completed" });
    // The lines held survived the refresh; the unchanged entry is the same
    // object, the changed one is new.
    expect(second?.entries[0]).toBe(first?.entries[0]);
    expect(second?.entries[1]).not.toBe(first?.entries[1]);

    // Nothing new: the same transcript.
    await advance(3000);
    expect(offsets).toEqual([0, 2, 3]);
    expect(result.current.transcript).toBe(second);

    held = { lines, partial: "" };
    await advance(3000);
    expect(offsets).toEqual([0, 2, 3, 3]);
    const third = result.current.transcript;
    expect(third?.entries.map((entry) => entry.kind)).toEqual([
      "status",
      "toolCall",
      "message",
    ]);
    expect(third?.entries[0]).toBe(first?.entries[0]);
    expect(third?.entries[1]).toBe(second?.entries[1]);
  });

  it("starts over at line 0 after a 404, and reads the data that follows", async () => {
    let found = false;
    const offsets: number[] = [];
    stubAgentic(server, {
      agentRunTranscripts: ({ offset }) => {
        offsets.push(offset);
        return found
          ? { status: "recording", lines: lines.slice(0, 2) }
          : { status: "none" };
      },
    });
    const { result } = renderHook(() =>
      useFetchAgentRunTranscript("run-1-migrate", "Running")
    );
    await waitFor(() => expect(result.current.transcript?.status).toBe("none"));
    found = true;
    await advance(3000);
    expect(result.current.transcript?.entries).toHaveLength(2);
    await advance(3000);
    expect(offsets).toEqual([0, 0, 2]);
    expect(result.current.transcript?.entries).toHaveLength(2);
  });

  it("reads another agent run from its own start", async () => {
    const offsets = serve(() => ({ lines: lines.slice(0, 1) }));
    const { result, rerender } = renderHook(
      ({ name }) => useFetchAgentRunTranscript(name, "Running"),
      { initialProps: { name: "run-1-migrate" } }
    );
    await waitFor(() =>
      expect(result.current.transcript?.entries).toHaveLength(1)
    );
    stubAgentic(server, {
      agentRunTranscripts: ({ name, offset }) => {
        offsets.push(offset);
        return name === "run-1-validate"
          ? { status: "complete", lines: [lines[3]] }
          : { status: "recording", lines: lines.slice(0, 1) };
      },
    });
    rerender({ name: "run-1-validate" });
    await waitFor(() =>
      expect(result.current.transcript?.status).toBe("complete")
    );
    expect(offsets).toEqual([0, 0]);
    expect(result.current.transcript?.entries).toMatchObject([
      { kind: "message", text: "Done." },
    ]);
  });
});
