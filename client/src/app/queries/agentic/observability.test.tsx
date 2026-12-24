import { QueryClient } from "@tanstack/react-query";

import { RunStatus, StageAgentRun } from "@app/agentic";
import {
  LogFixture,
  agenticError,
  recordedUpdate,
  stubAgentic,
} from "@app/test-config/agentic-stubs";
import { act, renderHook, waitFor } from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import {
  useAgentRunLogs,
  useFetchAgentRunTranscript,
  useFetchPlanRunAgentRuns,
} from "./observability";

beforeEach(() => {
  jest.useFakeTimers();
});
afterEach(() => {
  jest.useRealTimers();
});

/** Advances the clock a second at a time, so that each read settles. */
const advance = async (seconds: number) => {
  for (let second = 0; second < seconds; second += 1) {
    await act(() => jest.advanceTimersByTimeAsync(1000));
  }
};

/** Renders a hook of a stage in `phase`, over one cache for every phase. */
const renderInPhase = <T,>(
  hook: (phase: RunStatus) => T,
  phase: RunStatus = "Running"
) => {
  const { result, rerender } = renderHook(hook, {
    initialProps: phase,
    queryClient: new QueryClient(),
  });
  return { result, moveTo: rerender };
};

describe("an agent run's log", () => {
  /** Serves `log` as it stands, and lists the reads: by byte or by line. */
  const serveLog = (
    log: () => LogFixture | undefined | Promise<LogFixture | undefined>
  ) => {
    const reads: object[] = [];
    stubAgentic(server, {
      agentRunLogs: async ({ offset, line }) => {
        reads.push(line != null ? { line } : { offset });
        const agent = await log();
        return agent != null ? { agent } : agenticError(404);
      },
    });
    return reads;
  };

  const renderLog = (phase?: RunStatus) =>
    renderInPhase(
      (current) => useAgentRunLogs("run-1-migrate", ["agent"], current)[0],
      phase
    );

  it("waits for a log not written yet, then adds only what is new, and finishes a half line", async () => {
    let text: string | undefined;
    const reads = serveLog(() => (text != null ? { text } : undefined));
    const { result } = renderLog();
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current).toMatchObject({ lines: [], error: null });

    text = "one\ntwo (par";
    await advance(3);
    expect(result.current.lines).toEqual(["one", "two (par"]);
    text = "one\ntwo (partial)\nthree\n";
    await advance(3);
    expect(result.current.lines).toEqual(["one", "two (partial)", "three"]);
    expect(reads).toEqual([{ offset: 0 }, { offset: 0 }, { offset: 12 }]);
  });

  it("shows the last line once the stage ended, and reads no more", async () => {
    let text = "one\n";
    const reads = serveLog(() => ({ text }));
    const { result, moveTo } = renderLog();
    await waitFor(() => expect(result.current.lines).toEqual(["one"]));
    expect(result.current.complete).toBe(false);

    text = "one\nBUILD SUCCESS\n";
    moveTo("Succeeded");
    await advance(3);
    expect(result.current).toMatchObject({
      lines: ["one", "BUILD SUCCESS"],
      complete: true,
    });
    await advance(30);
    expect(reads).toHaveLength(2);
  });

  it.each<[string, LogFixture | undefined, LogFixture | undefined, object]>([
    [
      "its last line",
      { text: "one\n" },
      { text: "one\nBUILD FAILURE\n" },
      { lines: ["one", "BUILD FAILURE"] },
    ],
    ["that it is gone", undefined, undefined, { isNotFound: true }],
  ])(
    "shows %s when the stage ends during the first read",
    async (_, first, last, shown) => {
      let answerFirst = () => {};
      const firstAnswer = new Promise<LogFixture | undefined>((resolve) => {
        answerFirst = () => resolve(first);
      });
      const reads = serveLog(() => (reads.length === 1 ? firstAnswer : last));
      const { result, moveTo } = renderLog();
      await waitFor(() => expect(reads).toHaveLength(1));

      moveTo("Failed");
      answerFirst();
      await advance(3);
      expect(result.current).toMatchObject(shown);
      expect(reads).toHaveLength(2);
    }
  );

  it("goes on in the saved copy, which hides secrets, with no line lost or repeated", async () => {
    let log: LogFixture = { text: "one\ntoken=0123456789\nthree (par" };
    const reads = serveLog(() => log);
    const { result } = renderLog();
    await waitFor(() => expect(result.current.lines).toHaveLength(3));

    log = {
      text: "one\ntoken=[redacted]\nthree (partial)\nfour\n",
      source: "saved",
    };
    await advance(3);
    expect(result.current.lines).toEqual([
      "one",
      "token=0123456789",
      "three (partial)",
      "four",
    ]);
    expect(reads.slice(-1)).toEqual([{ line: 2 }]);
  });

  it("keeps what was read when the saved copy ends earlier", async () => {
    let log: LogFixture = { text: "one\nOOM: last wor" };
    serveLog(() => log);
    const { result, moveTo } = renderLog();
    await waitFor(() => expect(result.current.lines).toHaveLength(2));

    log = { text: "one\n", source: "saved" };
    moveTo("Failed");
    await advance(3);
    expect(result.current).toMatchObject({
      lines: ["one", "OOM: last wor"],
      complete: true,
    });
  });

  it("says that a run is not recorded only once its stage ended", async () => {
    serveLog(() => ({ text: "", source: "saved", isNotRecorded: true }));
    const { result, moveTo } = renderLog();
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.isNotRecorded).toBe(false);

    moveTo("Failed");
    await advance(3);
    expect(result.current).toMatchObject({ lines: [], isNotRecorded: true });
  });
});

describe("an agent run's transcript", () => {
  it("waits for the recorder, reads on from the lines it has, and once more after the end", async () => {
    const lines = [
      { sessionUpdate: "tool_call", toolCallId: "c1", title: "Read pom.xml" },
      {
        sessionUpdate: "tool_call_update",
        toolCallId: "c1",
        status: "completed",
      },
      {
        sessionUpdate: "agent_message_chunk",
        content: { type: "text", text: "Done." },
      },
    ].map((update) => recordedUpdate(update, "2026-11-17T09:00:00Z"));
    let written = 0;
    const offsets: number[] = [];
    stubAgentic(server, {
      agentRunTranscripts: ({ offset }) => {
        offsets.push(offset);
        if (written === 0) return { status: "none" };
        return {
          status: "recording",
          lines: lines.slice(0, written),
          // The next line, still being written.
          partial: lines[written]?.slice(0, 20),
        };
      },
    });
    const { result, moveTo } = renderInPhase((phase) =>
      useFetchAgentRunTranscript("run-1-migrate", phase)
    );
    await waitFor(() => expect(result.current.transcript?.status).toBe("none"));
    expect(result.current.fetchError).toBeNull();

    written = 1;
    await advance(3);
    expect(result.current.transcript?.entries).toMatchObject([
      { title: "Read pom.xml", status: "pending" },
    ]);
    written = 2;
    await advance(3);
    expect(result.current.transcript?.entries).toMatchObject([
      { title: "Read pom.xml", status: "completed" },
    ]);

    written = 3;
    moveTo("Succeeded");
    await advance(3);
    expect(result.current.transcript?.entries).toMatchObject([
      { kind: "toolCall" },
      { kind: "message", text: "Done." },
    ]);
    await advance(30);
    expect(offsets).toEqual([0, 0, 1, 2]);
  });
});

describe("a plan run's agent runs", () => {
  const agentRun = (phase: RunStatus): StageAgentRun => ({
    name: "run-1-migrate",
    runId: "1",
    stageId: "2",
    phase,
    containers: ["skill-loader", "agent"],
  });

  /** The agent runs of run 1, whose one stage is in the phase last set. */
  const renderAgentRuns = async () => {
    const hub = { isUp: true, phase: "Running" as RunStatus, reads: 0 };
    stubAgentic(server, {
      planRuns: () => (hub.isUp ? [] : agenticError(502)),
      stageAgentRuns: () => {
        hub.reads += 1;
        return [agentRun(hub.phase)];
      },
    });
    const rendered = renderInPhase((phase) =>
      useFetchPlanRunAgentRuns("1", phase)
    );
    await waitFor(() =>
      expect(rendered.result.current.agentRuns).toHaveLength(1)
    );
    return { hub, ...rendered };
  };

  it("are read at once when the run stops for approval, and once more when it ends", async () => {
    const { hub, result, moveTo } = await renderAgentRuns();
    // Without this read the next one would come 30 s later.
    hub.phase = "AwaitingApproval";
    moveTo("AwaitingApproval");
    await waitFor(() =>
      expect(result.current.agentRuns[0].phase).toBe("AwaitingApproval")
    );

    hub.phase = "Succeeded";
    moveTo("Succeeded");
    await waitFor(() =>
      expect(result.current.agentRuns[0].phase).toBe("Succeeded")
    );
    await advance(30);
    expect(hub.reads).toBe(3);
  });

  it("stay through a Hub outage, and catch up after it", async () => {
    const consoleError = jest.spyOn(console, "error").mockImplementation();
    const { hub, result } = await renderAgentRuns();
    hub.isUp = false;
    await advance(7);
    await waitFor(() => expect(result.current.fetchError).not.toBeNull());
    expect(result.current.agentRuns[0].phase).toBe("Running");

    hub.isUp = true;
    hub.phase = "Succeeded";
    await advance(6);
    expect(result.current.fetchError).toBeNull();
    expect(result.current.agentRuns[0].phase).toBe("Succeeded");
    consoleError.mockRestore();
  });
});
