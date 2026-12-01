import type {
  AgentRun,
  Condition,
  HarnessTerminationData,
} from "@app/api/agentic/contract";

import {
  explanatoryCondition,
  explanatoryMessage,
  failureStopReason,
  heldReason,
  runFailureReason,
  runVerification,
  unwrapStopReason,
  workflowRunFailureReason,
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

  it("drops a stop reason that only says how the turn ended", () => {
    const message = JSON.stringify({
      exitCode: 1,
      outcome: "failed",
      stopReason: "cancelled",
    });
    expect(unwrapStopReason(message)).toBeUndefined();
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

  it("says nothing when the harness's stop reason only ends the turn", () => {
    // An unanswered question ends with "cancelled", a crash with "end_turn":
    // neither says what went wrong, and the message is the same blob.
    for (const stopReason of ["cancelled", "end_turn"]) {
      const message = JSON.stringify({ exitCode: 1, stopReason });
      expect(
        explanatoryMessage(condition({ message }), { stopReason })
      ).toBeUndefined();
      expect(explanatoryMessage(condition({ message }))).toBeUndefined();
    }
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

  it("gives no reason rather than a stop reason that only ends the turn", () => {
    expect(
      runFailureReason(
        failedRun({
          terminationData: { stopReason: "cancelled" },
          conditions: [
            condition({
              message: JSON.stringify({ exitCode: 1, stopReason: "cancelled" }),
            }),
          ],
        })
      )
    ).toBeUndefined();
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

const ready = (reason: string, message: string): Condition => ({
  type: "Ready",
  status: "False",
  reason,
  message,
});

describe("heldReason", () => {
  const notReady = ready(
    "WorkflowNotReady",
    'AgentWorkflow "java-ee-to-quarkus" is not Ready'
  );

  it("says why a started run neither advances nor ends", () => {
    expect(
      heldReason({
        phase: "Running",
        startTime: "2026-11-30T10:00:00Z",
        conditions: [notReady],
      })
    ).toBe('AgentWorkflow "java-ee-to-quarkus" is not Ready');
  });

  it("says nothing before the start, once ended, or while it progresses", () => {
    expect(
      heldReason({ phase: "Pending", conditions: [notReady] })
    ).toBeUndefined();
    expect(
      heldReason({
        phase: "Failed",
        startTime: "2026-11-30T10:00:00Z",
        conditions: [notReady],
      })
    ).toBeUndefined();
    expect(
      heldReason({
        phase: "Running",
        startTime: "2026-11-30T10:00:00Z",
        conditions: [ready("StageRunning", 'Stage "assess" running')],
      })
    ).toBeUndefined();
    expect(heldReason(undefined)).toBeUndefined();
  });
});

describe("workflowRunFailureReason", () => {
  it("gives the run's own outcome when no stage explains it", () => {
    expect(
      workflowRunFailureReason({
        phase: "Failed",
        conditions: [
          ready("WorkflowNotFound", 'AgentWorkflow "java-ee" not found'),
        ],
      })
    ).toBe('AgentWorkflow "java-ee" not found');
    expect(
      workflowRunFailureReason({
        phase: "Failed",
        conditions: [
          ready("AgentRunDeleted", 'AgentRun "run-1-assess" was deleted'),
        ],
      })
    ).toBe('AgentRun "run-1-assess" was deleted');
  });

  it("leaves a stage's failure to its AgentRun, and says nothing unless failed", () => {
    expect(
      workflowRunFailureReason({
        phase: "Failed",
        conditions: [
          ready("StageFailed", 'Stage "assess" did not succeed: Failed'),
        ],
      })
    ).toBeUndefined();
    expect(
      workflowRunFailureReason({
        phase: "Running",
        conditions: [
          ready("WorkflowNotReady", 'AgentWorkflow "java-ee" is not Ready'),
        ],
      })
    ).toBeUndefined();
    expect(workflowRunFailureReason(undefined)).toBeUndefined();
  });
});

const COMMIT = "0123456789abcdef0123456789abcdef01234567";

/** A Succeeded AgentRun with a Verified condition and the harness's record. */
const verifiedRun = (
  status: Condition["status"],
  reason: string,
  verification?: unknown
): Pick<AgentRun, "status"> => ({
  status: {
    phase: "Succeeded",
    conditions: [
      condition({ type: "Succeeded", status: "True", reason: "Succeeded" }),
      { type: "Verified", status, reason, message: "The controller's verdict" },
    ],
    // Another harness may write anything there.
    ...(verification !== undefined
      ? { terminationData: { verification } as HarnessTerminationData }
      : {}),
  },
});

describe("runVerification", () => {
  it("reads each of the controller's verdicts, with the harness's reason and commit", () => {
    expect(
      runVerification(
        verifiedRun("True", "VerificationPassed", {
          status: "passed",
          commit: COMMIT,
        })
      )
    ).toEqual({ result: "passed", commit: COMMIT });
    expect(
      runVerification(
        verifiedRun("False", "VerificationFailed", {
          status: "failed",
          reason: " Build failed: mvn -q package ",
          commit: COMMIT,
        })
      )
    ).toEqual({
      result: "failed",
      reason: "Build failed: mvn -q package",
      commit: COMMIT,
    });
    expect(
      runVerification(
        verifiedRun("False", "VerificationIncomplete", {
          status: "incomplete",
          reason: "the verification pass ran out of its 10m budget",
        })
      )
    ).toEqual({
      result: "incomplete",
      reason: "the verification pass ran out of its 10m budget",
    });
    expect(
      runVerification(
        verifiedRun("False", "VerificationNotRun", {
          status: "notRun",
          reason: "docs/plan.md has no ## Verification section",
        })
      )
    ).toEqual({
      result: "notRun",
      reason: "docs/plan.md has no ## Verification section",
    });
    expect(
      runVerification(verifiedRun("Unknown", "VerificationNotReported"))
    ).toEqual({ result: "notReported" });
  });

  it("claims nothing for a verdict it does not know, and a pass only when True", () => {
    expect(
      runVerification(verifiedRun("False", "VerificationPartlyPassed"))
    ).toEqual({ result: "unknown" });
    expect(
      runVerification(verifiedRun("True", "VerificationSomethingNew"))
    ).toEqual({ result: "unknown" });
    expect(
      runVerification(verifiedRun("Unknown", "VerificationPassed"))
    ).toEqual({ result: "unknown" });
  });

  it("reads only the record's fields that type-check, and only a commit id", () => {
    expect(
      runVerification(
        verifiedRun("False", "VerificationFailed", {
          status: "failed",
          reason: 7,
          commit: "HEAD",
        })
      )
    ).toEqual({ result: "failed" });
    expect(
      runVerification(verifiedRun("False", "VerificationFailed", "failed"))
    ).toEqual({ result: "failed" });
  });

  it("gives nothing for a run without a Verified condition", () => {
    expect(
      runVerification({ status: { phase: "Running", conditions: [] } })
    ).toBeUndefined();
    expect(runVerification({})).toBeUndefined();
  });
});
