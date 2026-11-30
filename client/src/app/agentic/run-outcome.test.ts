import type { AgentRun, Condition } from "@app/api/agentic/contract";

import {
  explanatoryCondition,
  explanatoryMessage,
  failureStopReason,
  runFailureReason,
  unwrapStopReason,
} from "./run-outcome";

const PUSH_FAILURE =
  "final push: push konveyor/migration-1790082780: authentication required: No anonymous write access.";

describe("failureStopReason", () => {
  it("keeps a reason that explains a failure", () => {
    expect(failureStopReason({ stopReason: PUSH_FAILURE })).toBe(PUSH_FAILURE);
  });

  it("drops the stop reasons that only say how the turn ended", () => {
    expect(failureStopReason({ stopReason: "end_turn" })).toBeUndefined();
    expect(failureStopReason({ stopReason: " cancelled " })).toBeUndefined();
  });

  it("drops a blank, missing or non-string reason", () => {
    expect(failureStopReason(undefined)).toBeUndefined();
    expect(failureStopReason({ stopReason: "  " })).toBeUndefined();
    expect(
      failureStopReason({ stopReason: 42 } as unknown as {
        stopReason?: string;
      })
    ).toBeUndefined();
  });
});

describe("unwrapStopReason", () => {
  it("digs the stop reason out of a termination log", () => {
    const message = JSON.stringify({
      exitCode: 1,
      outcome: "failed",
      stopReason: PUSH_FAILURE,
    });
    expect(unwrapStopReason(message)).toBe(PUSH_FAILURE);
  });

  it("leaves plain text, other JSON and malformed JSON alone", () => {
    expect(unwrapStopReason("Agent exited with code 1")).toBeUndefined();
    expect(unwrapStopReason('{"error":"clone failed"}')).toBeUndefined();
    expect(unwrapStopReason('{"stopReason":')).toBeUndefined();
    expect(unwrapStopReason(undefined)).toBeUndefined();
  });
});

const condition = (overrides: Partial<Condition>): Condition => ({
  type: "Succeeded",
  status: "False",
  reason: "Failed",
  ...overrides,
});

describe("explanatoryCondition", () => {
  it("prefers Succeeded over Ready and skips healthy progress", () => {
    const ready = condition({ type: "Ready", reason: "AgentNotReady" });
    expect(explanatoryCondition([ready, condition({})])?.type).toBe(
      "Succeeded"
    );
    expect(explanatoryCondition([ready])).toBe(ready);
    expect(
      explanatoryCondition([condition({ type: "Ready", reason: "Running" })])
    ).toBeUndefined();
    expect(
      explanatoryCondition([condition({ status: "True" })])
    ).toBeUndefined();
  });
});

describe("explanatoryMessage", () => {
  it("shows the harness's stop reason for a failed run", () => {
    expect(
      explanatoryMessage(condition({ message: "{...}" }), {
        stopReason: PUSH_FAILURE,
      })
    ).toBe(PUSH_FAILURE);
  });

  it("shows other messages as they are", () => {
    expect(
      explanatoryMessage(
        condition({ reason: "LimitReached", message: "maxTurns reached" }),
        { stopReason: "end_turn" }
      )
    ).toBe("maxTurns reached");
  });
});

const failedRun = (status: AgentRun["status"]): Pick<AgentRun, "status"> => ({
  status: { phase: "Failed", ...status },
});

describe("runFailureReason", () => {
  it("reads the harness's sentence first, then the condition", () => {
    expect(
      runFailureReason(
        failedRun({
          terminationData: { stopReason: PUSH_FAILURE },
          conditions: [condition({ message: "Sandbox failed" })],
        })
      )
    ).toBe(PUSH_FAILURE);
    expect(
      runFailureReason(
        failedRun({
          terminationData: { stopReason: "end_turn" },
          conditions: [
            condition({ reason: "Refused", message: "Handoff: blocked" }),
          ],
        })
      )
    ).toBe("Handoff: blocked");
  });

  it("says nothing for a run that did not fail or gives no reason", () => {
    expect(
      runFailureReason({
        status: {
          phase: "Succeeded",
          terminationData: { stopReason: PUSH_FAILURE },
        },
      })
    ).toBeUndefined();
    expect(runFailureReason(failedRun({}))).toBeUndefined();
    expect(runFailureReason({})).toBeUndefined();
  });
});
