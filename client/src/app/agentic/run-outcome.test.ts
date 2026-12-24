import type {
  AgentRun,
  Condition,
  HarnessTerminationData,
} from "@app/api/agentic/contract";

import {
  failureReasonText,
  heldReason,
  isGitWriteAccessFailure,
  planRunFailureReason,
  runFailureReason,
  runPush,
  runVerification,
  stageFailedMessage,
} from "./run-outcome";

const PUSH_FAILURE =
  "final push: push konveyor/migration-1790082780: authentication required: No anonymous write access.";

const condition = (overrides: Partial<Condition>): Condition => ({
  type: "Succeeded",
  status: "False",
  reason: "Failed",
  ...overrides,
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
});

describe("planRunFailureReason", () => {
  const failed = (reason: string, message: string) => ({
    phase: "Failed",
    conditions: [ready(reason, message)],
  });

  it("shows only the stop reason from the harness's termination log", () => {
    const log = JSON.stringify({ outcome: "error", stopReason: PUSH_FAILURE });
    expect(
      planRunFailureReason(
        failed("StageFailed", stageFailedMessage("migrate", log))
      )
    ).toBe(`Stage "migrate" did not succeed: ${PUSH_FAILURE}`);
    // A cancelled turn, as when the agent's question goes unanswered.
    expect(
      planRunFailureReason(
        failed(
          "StageFailed",
          stageFailedMessage(
            "act",
            JSON.stringify({ outcome: "failed", stopReason: "cancelled" })
          )
        )
      )
    ).toBe('Stage "act" did not succeed: cancelled');
  });
});

describe("failureReasonText", () => {
  it.each([
    ["cancelled", "The turn was canceled."],
    [
      'Stage "act" did not succeed: cancelled',
      'Stage "act" did not succeed: The turn was canceled.',
    ],
    [
      'Stage "act" did not succeed: Build cancelled',
      'Stage "act" did not succeed: Build cancelled',
    ],
  ])("puts a cancelled turn in words, and nothing else: %s", (reason, text) => {
    expect(failureReasonText(reason, "The turn was canceled.")).toBe(text);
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
  it("reads the controller's verdict, with the harness's reason and commit", () => {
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
      runVerification(verifiedRun("Unknown", "VerificationNotReported"))
    ).toEqual({ result: "notReported" });
  });

  it("claims nothing for a verdict it does not know, and a pass only when True", () => {
    expect(
      runVerification(verifiedRun("False", "VerificationPartlyPassed"))
    ).toEqual({ result: "unknown" });
    expect(
      runVerification(verifiedRun("Unknown", "VerificationPassed"))
    ).toEqual({ result: "unknown" });
  });
});

describe("isGitWriteAccessFailure", () => {
  it.each([
    // Wrapped, as a workflow run words its failed stage.
    'Stage "migrate" did not succeed: git write access: no write access to https://github.com/konveyor/app with credential "github-readonly": the token can read but not push',
    // A final push refused, in go-git's words.
    "final push: push konveyor/migration-1790082780: authentication required: No anonymous write access.",
  ])("is a push the repository refused: %s", (reason) => {
    expect(isGitWriteAccessFailure(reason)).toBe(true);
  });
});

describe("runPush", () => {
  const pushOf = (push: unknown) =>
    runPush({
      status: {
        phase: "Succeeded",
        terminationData: { push } as HarnessTerminationData,
      },
    });

  it("reads each status the harness writes, with its details", () => {
    const pushed = {
      status: "pushed",
      branch: "konveyor/quarkus",
      base: "9f1c2d3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e",
      commit: "4f2a9c1e7b3d5a6f8e9d0c1b2a3f4e5d6c7b8a9f",
      commits: 7,
    };
    expect(pushOf(pushed)).toEqual(pushed);
    // Nothing added is a measurement.
    const noChanges = { status: "noChanges", branch: "main", commits: 0 };
    expect(pushOf(noChanges)).toEqual(noChanges);
    const failed = { status: "failed", reason: "non-fast-forward update" };
    expect(pushOf(failed)).toEqual(failed);
  });
});
