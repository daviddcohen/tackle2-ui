/**
 * Observability adapters: recorded transcript -> entries and usage, and
 * AgentRun (+ Gateway) -> stage agent run.
 *
 * `__fixtures__/recorded-transcript/migrate-stage.jsonl` is written by hand in
 * the line format of the proposed transcript route: `{t, frame}` and `{gap}`.
 * Its frames have the shapes that the harness's tests and goose v1.55.0 use
 * (`harness/internal/acp/session_test.go`,
 * `crates/goose-sdk-types/src/custom_notifications.rs`). It ends with a
 * request, which a recorder would leave out, and with a line that was cut off.
 */
import * as fs from "fs";
import * as path from "path";

import * as yaml from "js-yaml";

import type * as Crd from "@app/api/agentic/contract";
import type {
  ProposedAgentRun,
  ProposedAgentRunStatus,
} from "@app/api/agentic/proposed";

import {
  TranscriptFolder,
  foldTranscript,
  parseRecordedTranscript,
  toStageAgentRun,
  withLiveUsage,
} from "./index";

const fixture = (...parts: string[]) =>
  fs.readFileSync(path.join(__dirname, "__fixtures__", ...parts), "utf8");

const recorded = fixture("recorded-transcript", "migrate-stage.jsonl");

const gateway = yaml.load(
  fixture("agentic-controller-d2d229c8", "samples", "gateway_anthropic.yaml")
) as Crd.Gateway;

const acp = (update: Record<string, unknown>, t = "2026-11-06T10:00:00Z") => ({
  t,
  frame: {
    jsonrpc: "2.0",
    method: "session/update",
    params: { sessionId: "s1", update },
  },
});

describe("foldTranscript", () => {
  const folded = foldTranscript(parseRecordedTranscript(recorded));

  it("folds the recorded frames into ordered entries, without its torn line", () => {
    expect(parseRecordedTranscript(recorded)).toHaveLength(28);
    expect(folded.entries.map((entry) => entry.kind)).toEqual([
      "plan",
      "thought",
      "message",
      "toolCall",
      "toolCall",
      "gap",
      "status",
      "message",
      "message",
      "message",
      "toolCall",
      "status",
    ]);
  });

  it("joins streamed chunks of one message and splits on a new message id", () => {
    expect(folded.entries[1]).toMatchObject({
      kind: "thought",
      text: "The analysis found 42 incidents. Start with the persistence layer.",
    });
    expect(folded.entries[2]).toMatchObject({
      kind: "message",
      role: "agent",
      text: "I will replace the `javax.persistence` imports first, then build.",
    });
    expect(folded.entries[8]).toMatchObject({
      text: "Understood, the timers stay.",
    });
    expect(folded.entries[9]).toMatchObject({ text: "The build now passes." });
  });

  it("shows a steer as a user message and drops the replayed prompt", () => {
    const users = folded.entries.filter(
      (entry) => entry.kind === "message" && entry.role === "user"
    );
    expect(users).toEqual([
      expect.objectContaining({ text: "Keep the EJB timers for now." }),
    ]);
  });

  it("merges tool call updates into their call, with output and diffs", () => {
    expect(folded.entries[3]).toEqual({
      kind: "toolCall",
      id: "3",
      at: "2026-11-06T10:00:09.004Z",
      toolCallId: "toolu_01RdX",
      title:
        "developer__text_editor · src/main/java/com/example/coolstore/model/Product.java",
      toolKind: "edit",
      status: "completed",
      output: "The file has been edited.",
      diffs: [
        {
          path: "src/main/java/com/example/coolstore/model/Product.java",
          oldText: "import javax.persistence.Entity;",
          newText: "import jakarta.persistence.Entity;",
        },
      ],
    });
    expect(folded.entries[4]).toMatchObject({
      toolCallId: "toolu_02Mvn",
      toolKind: "execute",
      status: "failed",
      output: expect.stringContaining("package javax.ejb does not exist"),
    });
    expect(folded.entries[10]).toMatchObject({
      toolCallId: "harness-push-1",
      status: "completed",
    });
    expect(folded.entries[10]).not.toHaveProperty("output");
  });

  it("replaces a tool call's content with each update that carries content (ACP)", () => {
    const { entries } = foldTranscript([
      acp({
        sessionUpdate: "tool_call",
        toolCallId: "t1",
        title: "Build",
        kind: "execute",
        status: "pending",
      }),
      acp({
        sessionUpdate: "tool_call_update",
        toolCallId: "t1",
        status: "in_progress",
        content: [
          { type: "content", content: { type: "text", text: "Compiling" } },
          { type: "diff", path: "a.txt", oldText: "a", newText: "b" },
        ],
      }),
      acp({
        sessionUpdate: "tool_call_update",
        toolCallId: "t1",
        status: "completed",
        content: [
          { type: "content", content: { type: "text", text: "Build passed" } },
          { type: "diff", path: "a.txt", oldText: "a", newText: "c" },
        ],
      }),
      // No content: the call keeps what it has.
      acp({
        sessionUpdate: "tool_call_update",
        toolCallId: "t1",
        title: "Build all",
      }),
    ]);
    expect(entries).toEqual([
      expect.objectContaining({
        toolCallId: "t1",
        title: "Build all",
        status: "completed",
        output: "Build passed",
        diffs: [{ path: "a.txt", oldText: "a", newText: "c" }],
      }),
    ]);
  });

  it("keeps notices, drops progress lines, and marks the gap", () => {
    expect(
      folded.entries
        .filter((entry) => entry.kind === "status")
        .map((entry) => (entry.kind === "status" ? entry.text : ""))
    ).toEqual([
      "Context compacted to stay within the model's window.",
      "Stage succeeded: results pushed to konveyor/migration-1730887200.",
    ]);
    expect(folded.entries[5]).toEqual({
      kind: "gap",
      id: "5",
      from: "2026-11-06T10:00:14.000Z",
      to: "2026-11-06T10:02:44.000Z",
    });
  });

  it("folds usage: latest snapshot, peak, compactions, tokens, cost, turns", () => {
    expect(folded.usage).toEqual({
      contextUsed: 41003,
      contextSize: 200000,
      peakContextUsed: 164310,
      compactions: 1,
      inputTokens: 402833,
      outputTokens: 9840,
      cost: 1.41,
      currency: "USD",
      turnsUsed: 31,
      maxTurns: 150,
      model: "Claude Sonnet 4.5",
    });
  });

  it("treats a zero as not reported (goose on Bedrock)", () => {
    const { usage } = foldTranscript([
      acp({
        sessionUpdate: "usage_update",
        used: 0,
        contextLimit: 200000,
        accumulatedInputTokens: 0,
        accumulatedOutputTokens: 0,
      }),
    ]);
    expect(usage).toEqual({ contextSize: 200000 });
  });

  it("gives no cost when it saw only a part of the run", () => {
    const folder = new TranscriptFolder();
    folder.apply(
      { sessionUpdate: "message_usage", usage: { cost: 0.5 } },
      "2026-11-06T10:01:00Z"
    );
    expect(folder.result().usage.cost).toBeUndefined();
  });
});

const agentRun = (
  status: ProposedAgentRunStatus,
  execution: Crd.ExecutionSpec = { mode: "auto", maxTurns: 150 }
): ProposedAgentRun => ({
  apiVersion: "konveyor.io/v1alpha1",
  kind: "AgentRun",
  metadata: { name: "run-1-migrate" },
  spec: { agentRef: "code-migrator", gateway: "anthropic", execution },
  status,
});

const running = agentRun({
  phase: "Running",
  sandboxName: "run-1-migrate",
  startTime: "2026-11-06T10:00:00Z",
});

const succeeded = agentRun({
  phase: "Succeeded",
  sandboxName: "run-1-migrate",
  startTime: "2026-11-06T10:00:00Z",
  completionTime: "2026-11-06T10:45:00Z",
  terminationData: {
    exitCode: 0,
    outcome: "succeeded",
    stopReason: "end_turn",
    usage: { turnsUsed: 166, contextUsed: 121000, contextSize: 200000 },
  },
});

describe("withLiveUsage", () => {
  const live = {
    contextUsed: 50000,
    contextSize: 180000,
    peakContextUsed: 60000,
    compactions: 0,
    inputTokens: 80000,
    outputTokens: 4000,
    turnsUsed: 12,
    maxTurns: 100,
    cost: 0.4,
    currency: "USD",
    model: "Claude Sonnet 4.5",
  };
  const context = { runId: "1", stageId: "2", gateway };

  it("adds the live session's usage to a running agent run, but not its peak or compactions", () => {
    const run = toStageAgentRun(running, context);
    expect(withLiveUsage(run, live)).toEqual({
      ...run,
      usage: {
        contextUsed: 50000,
        // The agent's own limit, not the Gateway's window.
        contextSize: 180000,
        inputTokens: 80000,
        outputTokens: 4000,
        turnsUsed: 12,
        maxTurns: 150,
        cost: 0.4,
        currency: "USD",
        model: "claude-sonnet-4-5-20250929",
      },
    });
  });
});

describe("toStageAgentRun", () => {
  it("maps a running AgentRun", () => {
    expect(
      toStageAgentRun(running, {
        runId: "1",
        stageId: "2",
        gateway,
      })
    ).toEqual({
      name: "run-1-migrate",
      runId: "1",
      stageId: "2",
      phase: "Running",
      podName: "run-1-migrate",
      containers: ["skill-loader", "agent"],
      startedAt: "2026-11-06T10:00:00Z",
      usage: {
        contextSize: 200000,
        maxTurns: 150,
        model: "claude-sonnet-4-5-20250929",
      },
      logSource: "live",
    });
  });

  it("maps a finished AgentRun with saved logs", () => {
    expect(
      toStageAgentRun(succeeded, { runId: "1", stageId: "2" })
    ).toMatchObject({
      phase: "Succeeded",
      completedAt: "2026-11-06T10:45:00Z",
      logSource: "saved",
      usage: { contextUsed: 121000, contextSize: 200000, turnsUsed: 166 },
    });
  });

  it("leaves out a context that the run reports as zero", () => {
    const run = agentRun({
      phase: "Succeeded",
      terminationData: { usage: { contextUsed: 0, contextSize: 200000 } },
    });
    expect(
      toStageAgentRun(run, { runId: "1", stageId: "2" }).usage?.contextUsed
    ).toBeUndefined();
  });

  it("maps the application from the label, named from the index", () => {
    const labelled: ProposedAgentRun = {
      ...running,
      metadata: {
        name: "run-1-migrate-app-8",
        labels: { "konveyor.io/application": "8" },
      },
      spec: { ...running.spec, env: [{ name: "APP_ID", value: "3" }] },
    };
    expect(
      toStageAgentRun(labelled, {
        runId: "1",
        stageId: "2",
        applicationNames: new Map([[8, "Inventory Service"]]),
      }).application
    ).toEqual({ id: 8, name: "Inventory Service" });
  });

  it("reads ACPReady: True is ready, False is not, absent is unset", () => {
    const withAcp = (status: Crd.Condition["status"]) =>
      agentRun({
        ...running.status,
        conditions: [{ type: "ACPReady", status, reason: "Listening" }],
      });
    const context = { runId: "1", stageId: "2" };
    expect(toStageAgentRun(withAcp("True"), context).acpReady).toBe(true);
    expect(toStageAgentRun(withAcp("False"), context).acpReady).toBe(false);
    expect(toStageAgentRun(running, context)).not.toHaveProperty("acpReady");
  });

  it("reads the verdict on the tree it pushed", () => {
    // A stage the harness verified and found failing still Succeeded: the
    // verdict never changes the phase (agentic-controller#302).
    const verified = agentRun({
      ...succeeded.status,
      conditions: [
        { type: "Succeeded", status: "True", reason: "Succeeded" },
        {
          type: "Verified",
          status: "False",
          reason: "VerificationFailed",
          message:
            "A verification command in the run's plan did not pass on commit 4f2a9c1e7b3d: Test failed: mvn -q verify. status.terminationData.verification.commands records each command and its exit code",
        },
      ],
      terminationData: {
        ...succeeded.status?.terminationData,
        verification: {
          status: "failed",
          reason: "Test failed: mvn -q verify",
          commit: "4f2a9c1e7b3d5a6f8e9d0c1b2a3f4e5d6c7b8a9f",
          commands: [
            { label: "Build", status: "passed", exitCode: 0 },
            { label: "Test", status: "failed", exitCode: 1, output: "FAIL" },
          ],
        },
      },
    });
    const context = { runId: "1", stageId: "2" };
    const shown = toStageAgentRun(verified, context);
    expect(shown).toMatchObject({
      phase: "Succeeded",
      verification: {
        result: "failed",
        reason: "Test failed: mvn -q verify",
        commit: "4f2a9c1e7b3d5a6f8e9d0c1b2a3f4e5d6c7b8a9f",
      },
    });
    // Running, it has no verdict yet.
    expect(toStageAgentRun(running, context)).not.toHaveProperty(
      "verification"
    );
  });

  it("reads what the run left on its branch", () => {
    const push = {
      status: "pushed",
      branch: "konveyor/quarkus",
      base: "9f1c2d3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e",
      commit: "4f2a9c1e7b3d5a6f8e9d0c1b2a3f4e5d6c7b8a9f",
      commits: 7,
    };
    const context = { runId: "1", stageId: "2" };
    const shown = toStageAgentRun(
      agentRun({
        ...succeeded.status,
        terminationData: { ...succeeded.status?.terminationData, push },
      }),
      context
    );
    expect(shown.push).toEqual(push);
    // A run that ended before its final push, or an older harness: unknown.
    expect(toStageAgentRun(succeeded, context)).not.toHaveProperty("push");
  });
});
