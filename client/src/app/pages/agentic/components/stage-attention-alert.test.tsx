import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";

import { PlanRun, StageRun, getStageAttention } from "@app/agentic";
import { withCapabilities } from "@app/test-config/capabilities";
import { render, screen, waitFor, within } from "@app/test-config/test-utils";

import {
  LiveSessionAlert,
  StageAttentionAlert,
  StageAttentionAlertProps,
} from "./stage-attention-alert";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);

const stage = (
  order: number,
  name: string,
  status: StageRun["status"],
  overrides: Partial<StageRun> = {}
): StageRun => ({
  stageId: String(order),
  name,
  agent: { id: String(order), name: `${name} Agent` },
  instructions: "",
  requiresApproval: false,
  order,
  status,
  ...overrides,
});

const planRun = (
  status: PlanRun["status"],
  stageRuns: StageRun[],
  applications = 3
): PlanRun => ({
  id: "1",
  name: "Run #1: Java EE to Quarkus",
  planId: "1",
  planName: "Java EE to Quarkus",
  applications: Array.from({ length: applications }, (_, index) => ({
    id: index + 1,
    name: `App ${index + 1}`,
  })),
  status,
  targetBranch: "konveyor/agentic-migration",
  startedAt: "2026-11-10T10:06:00Z",
  stageRuns,
});

const awaiting = planRun("AwaitingApproval", [
  stage(2, "Migrate", "Pending"),
  stage(1, "Prepare proposal", "AwaitingApproval", { requiresApproval: true }),
  stage(3, "Validate", "Pending"),
]);

const failed = planRun("Failed", [
  stage(1, "Prepare proposal", "Failed", {
    output:
      "Error: Unable to resolve dependency tree.\n14 conflicting packages.",
  }),
  stage(2, "Migrate", "Pending"),
]);

const reviewStageTo = (stageRun: StageRun) => ({
  to: `/plan-runs/1/stages/${stageRun.stageId}`,
});

const renderAlert = (props: StageAttentionAlertProps) =>
  render(
    <MemoryRouter>
      <StageAttentionAlert {...props} />
    </MemoryRouter>
  );

const alertBox = () =>
  screen.getAllByRole("heading")[0].closest(".pf-v6-c-alert") as HTMLElement;

describe("getStageAttention", () => {
  /** A real Hub: approvals are live, and nothing holds the next stage back. */
  const live = { stageApproval: false };

  it("finds the decision, then a failure, on the whole run", () => {
    expect(getStageAttention(awaiting)).toMatchObject({
      kind: "approval",
      stageRun: { name: "Prepare proposal" },
      next: { name: "Migrate" },
    });
    expect(getStageAttention(failed)).toMatchObject({
      kind: "failed",
      stageRun: { name: "Prepare proposal" },
    });
    expect(getStageAttention(planRun("Failed", []))).toEqual({
      kind: "failed",
    });
    expect(
      getStageAttention(planRun("Running", [stage(1, "A", "Running")]))
    ).toBeUndefined();
  });

  it("says why a stage has not run on its own page", () => {
    const byName = (name: string) =>
      awaiting.stageRuns.find((s) => s.name === name);
    const [first, last] = [byName("Migrate"), byName("Validate")];
    expect(getStageAttention(awaiting, first, { stageApproval: true })).toEqual(
      {
        kind: "pending",
        key: "agentic.stageAttention.startsAfterApproval",
        values: { stage: "Prepare proposal" },
      }
    );
    // Without durable approvals nothing holds the next stage back: it
    // starts when the previous one finishes.
    expect(getStageAttention(awaiting, first, live)).toEqual({
      kind: "pending",
      key: "agentic.stageAttention.startsAfterStage",
      values: { stage: "Prepare proposal" },
    });
    expect(getStageAttention(awaiting, last, live)).toEqual({
      kind: "pending",
      key: "agentic.stageAttention.startsAfterStage",
      values: { stage: "Migrate" },
    });
    const queued = planRun("Pending", [
      stage(1, "Prepare proposal", "Pending"),
    ]);
    expect(getStageAttention(queued, queued.stageRuns[0], live)).toEqual({
      kind: "pending",
      key: "agentic.stageAttention.startsWithRun",
    });
    expect(getStageAttention(failed, failed.stageRuns[1], live)).toEqual({
      kind: "pending",
      key: "agentic.stageAttention.didNotRunStageFailed",
      values: { stage: "Prepare proposal" },
    });
    const stopped = planRun("Failed", [stage(1, "Migrate", "Pending")]);
    expect(getStageAttention(stopped, stopped.stageRuns[0], live)).toEqual({
      kind: "pending",
      key: "agentic.stageAttention.didNotRunRunFailed",
    });
  });

  it("says a stage whose agent run waits is starting, not that it waits for the run", () => {
    const starting = planRun("Running", [
      { ...stage(1, "Prepare proposal", "Pending"), starting: true },
    ]);
    expect(getStageAttention(starting, starting.stageRuns[0], live)).toEqual({
      kind: "pending",
      key: "agentic.stageAttention.starting",
    });
  });
});

describe("StageAttentionAlert, approval", () => {
  it("asks an approver on the run page and confirms before approving", async () => {
    const user = userEvent.setup();
    const onApprove = jest.fn().mockResolvedValue(undefined);
    renderAlert({
      surface: "run",
      planRun: awaiting,
      onApprove,
      reviewStageTo,
    });

    expect(
      screen.getByRole("heading", { name: /Prepare proposal needs approval/ })
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Prepare proposal Agent finished Prepare proposal. Review it, then approve to start Migrate."
      )
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Review stage" })).toHaveAttribute(
      "href",
      "/plan-runs/1/stages/1"
    );
    expect(
      screen.queryByRole("button", { name: "Reject" })
    ).not.toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: "Approve and continue" })
    );
    expect(onApprove).not.toHaveBeenCalled();
    const dialog = screen.getByRole("dialog");
    expect(
      within(dialog).getByRole("heading", { name: "Approve and continue?" })
    ).toBeInTheDocument();
    expect(dialog).toHaveTextContent(
      "Prepare proposal is approved and Migrate starts next. This decision applies to all 3 applications in Run #1: Java EE to Quarkus."
    );

    await user.click(
      within(dialog).getByRole("button", { name: "Approve and continue" })
    );
    expect(onApprove).toHaveBeenCalledWith(
      expect.objectContaining({ stageId: "1" })
    );
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    );
  });

  it("never says 'your approval' to someone who cannot approve", () => {
    renderAlert({ surface: "run", planRun: awaiting, reviewStageTo });

    expect(
      screen.getByText(
        "Prepare proposal Agent finished Prepare proposal. Waiting for approval."
      )
    ).toBeInTheDocument();
    expect(screen.queryAllByRole("button")).toHaveLength(0);
    // No buttons: navigation is the alert's action link.
    expect(screen.getByRole("link", { name: "Review stage" })).toHaveAttribute(
      "href",
      "/plan-runs/1/stages/1"
    );
  });

  it("points at the evidence on the stage page, without a link to itself", () => {
    const oneApplication = {
      ...awaiting,
      applications: [awaiting.applications[0]],
    };
    renderAlert({
      surface: "stage",
      planRun: oneApplication,
      stageRun: oneApplication.stageRuns[1],
      onApprove: jest.fn(),
      reviewStageTo,
    });

    // Approval stages are not recorded: the logs, not the transcript.
    expect(
      screen.getByText(
        "Prepare proposal Agent finished Prepare proposal. Check its logs and commits, then approve to start Migrate."
      )
    ).toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("says approving moves every application of a run on several", () => {
    const { unmount } = renderAlert({
      surface: "stage",
      planRun: awaiting,
      stageRun: awaiting.stageRuns[1],
      applicationName: "App 2",
      onApprove: jest.fn(),
    });
    expect(
      screen.getByText(
        "Prepare proposal Agent finished Prepare proposal for App 2. Check its logs and commits, then approve to start Migrate for all 3 applications."
      )
    ).toBeInTheDocument();
    unmount();
    // Several applications wait: none is named.
    renderAlert({
      surface: "stage",
      planRun: awaiting,
      stageRun: awaiting.stageRuns[1],
      onApprove: jest.fn(),
    });
    expect(
      screen.getByText(
        "Prepare proposal Agent finished Prepare proposal. Check each application's logs and commits, then approve to start Migrate for all 3 applications."
      )
    ).toBeInTheDocument();
  });

  it("asks to check the commits only on a server without logs", () => {
    withCapabilities({ agentRunLogs: false });
    const oneApplication = {
      ...awaiting,
      applications: [awaiting.applications[0]],
    };
    const bodies: [Partial<StageAttentionAlertProps>, string][] = [
      [
        { planRun: oneApplication, stageRun: oneApplication.stageRuns[1] },
        "Prepare proposal Agent finished Prepare proposal. Check its commits, then approve to start Migrate.",
      ],
      [
        { applicationName: "App 2" },
        "Prepare proposal Agent finished Prepare proposal for App 2. Check its commits, then approve to start Migrate for all 3 applications.",
      ],
      [
        {},
        "Prepare proposal Agent finished Prepare proposal. Check each application's commits, then approve to start Migrate for all 3 applications.",
      ],
    ];
    for (const [props, body] of bodies) {
      const { unmount } = renderAlert({
        surface: "stage",
        planRun: awaiting,
        stageRun: awaiting.stageRuns[1],
        onApprove: jest.fn(),
        ...props,
      } as StageAttentionAlertProps);
      expect(screen.getByText(body)).toBeInTheDocument();
      unmount();
    }
    const last = planRun(
      "AwaitingApproval",
      [stage(1, "Validate", "AwaitingApproval")],
      1
    );
    renderAlert({
      surface: "stage",
      planRun: last,
      stageRun: last.stageRuns[0],
      onApprove: jest.fn(),
    });
    expect(
      screen.getByText(
        "Validate Agent finished Validate. Check its commits, then approve to complete the run."
      )
    ).toBeInTheDocument();
  });

  it("completes the run when no stage follows", async () => {
    const user = userEvent.setup();
    const last = planRun(
      "AwaitingApproval",
      [stage(1, "Validate", "AwaitingApproval")],
      1
    );
    renderAlert({
      surface: "run",
      planRun: last,
      onApprove: jest.fn(),
      reviewStageTo,
    });

    expect(
      screen.getByText(
        "Validate Agent finished Validate. Review it, then approve to complete the run."
      )
    ).toBeInTheDocument();
    await user.click(
      screen.getByRole("button", { name: "Approve and continue" })
    );
    expect(screen.getByRole("dialog")).toHaveTextContent(
      "Validate is approved and the run completes. This decision applies to the only application in Run #1: Java EE to Quarkus."
    );
  });

  it("picks the body from the surface, not from the callbacks", () => {
    renderAlert({
      surface: "application",
      planRun: awaiting,
      onApprove: jest.fn(),
      reviewStageTo,
    });
    expect(
      screen.getByText(
        "Prepare proposal Agent finished Prepare proposal in Run #1: Java EE to Quarkus. Approving starts Migrate for this application."
      )
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Reject" })
    ).not.toBeInTheDocument();
  });

  it("offers Reject with a warning confirm on the application tab", async () => {
    const user = userEvent.setup();
    const onReject = jest.fn().mockResolvedValue(undefined);
    renderAlert({
      surface: "application",
      planRun: awaiting,
      onApprove: jest.fn(),
      onReject,
      reviewStageTo,
    });

    expect(
      screen.getByText(
        "Prepare proposal Agent finished Prepare proposal in Run #1: Java EE to Quarkus. Approving starts Migrate for this application."
      )
    ).toBeInTheDocument();
    // One action row: Approve, Reject, Review stage.
    const row = alertBox().querySelector(".pf-v6-c-action-list") as HTMLElement;
    expect(
      Array.from(row.querySelectorAll("button, a")).map((el) => el.textContent)
    ).toEqual(["Approve and continue", "Reject", "Review stage"]);

    await user.click(screen.getByRole("button", { name: "Reject" }));
    const dialog = screen.getByRole("dialog");
    expect(
      within(dialog).getByRole("heading", { name: /Reject and fail the run\?/ })
    ).toBeInTheDocument();
    expect(dialog).toHaveTextContent(
      "Prepare proposal is marked failed and the run stops for this application. This decision applies only to this application in Run #1: Java EE to Quarkus. This action cannot be undone."
    );
    await user.click(within(dialog).getByRole("button", { name: "Reject" }));
    expect(onReject).toHaveBeenCalledWith(
      expect.objectContaining({ stageId: "1" })
    );
  });

  it("hands focus to the page once a decision is done and its dialog gone", async () => {
    const user = userEvent.setup();
    const isDialogShown: boolean[] = [];
    const onDecided = jest.fn(() =>
      isDialogShown.push(screen.queryByRole("dialog") != null)
    );
    renderAlert({
      surface: "run",
      planRun: awaiting,
      onApprove: jest.fn().mockResolvedValue(undefined),
      onDecided,
      reviewStageTo,
    });
    const opener = screen.getByRole("button", {
      name: "Approve and continue",
    });
    await user.click(opener);
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Approve and continue",
      })
    );
    await waitFor(() => expect(onDecided).toHaveBeenCalledTimes(1));
    expect(isDialogShown).toEqual([false]);
    // The dialog returned focus to its opener before the page moved it on.
    expect(opener).toHaveFocus();
  });

  it("closes the confirm when the decision fails", async () => {
    const user = userEvent.setup();
    const onDecided = jest.fn();
    renderAlert({
      surface: "run",
      planRun: awaiting,
      onApprove: jest.fn().mockRejectedValue(new Error("409")),
      onDecided,
      reviewStageTo,
    });
    await user.click(
      screen.getByRole("button", { name: "Approve and continue" })
    );
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Approve and continue",
      })
    );
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    );
    // Nothing was decided: focus stays with the alert.
    expect(onDecided).not.toHaveBeenCalled();
  });

  it("is a live region titled by an h2", () => {
    const { unmount } = renderAlert({
      surface: "run",
      planRun: awaiting,
      reviewStageTo,
    });
    expect(
      screen.getByRole("heading", {
        level: 2,
        name: /Prepare proposal needs approval/,
      })
    ).toBeInTheDocument();
    expect(alertBox()).toHaveAttribute("aria-live", "polite");
    unmount();

    renderAlert({
      surface: "run",
      planRun: failed,
      reviewStageTo,
    });
    expect(
      screen.getByRole("heading", { level: 2, name: /Prepare proposal failed/ })
    ).toBeInTheDocument();
    expect(alertBox()).toHaveAttribute("aria-live", "polite");
  });
});

describe("StageAttentionAlert, View logs on the stage page", () => {
  const viewLogsTo = { to: "/plan-runs/1/stages/1?tab=logs" };

  it("links a stage that needs approval to its logs, beside the decision", () => {
    renderAlert({
      surface: "stage",
      planRun: awaiting,
      stageRun: awaiting.stageRuns[1],
      onApprove: jest.fn(),
      viewLogsTo,
    });
    expect(screen.getByRole("link", { name: "View logs" })).toHaveAttribute(
      "href",
      viewLogsTo.to
    );
    expect(
      screen.getByRole("button", { name: "Approve and continue" })
    ).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Review stage" })).toBeNull();
  });

  it("links a failed stage to its logs, with or without Run migration plan", () => {
    const { unmount } = renderAlert({
      surface: "stage",
      planRun: failed,
      stageRun: failed.stageRuns[0],
      onRunMigrationPlan: jest.fn(),
      viewLogsTo,
    });
    expect(screen.getByRole("link", { name: "View logs" })).toHaveAttribute(
      "href",
      viewLogsTo.to
    );
    unmount();

    renderAlert({
      surface: "stage",
      planRun: failed,
      stageRun: failed.stageRuns[0],
      viewLogsTo,
    });
    expect(screen.getByRole("link", { name: "View logs" })).toHaveAttribute(
      "href",
      viewLogsTo.to
    );
  });

  it("tells the stage page when View logs is followed", async () => {
    const onViewLogs = jest.fn();
    renderAlert({
      surface: "stage",
      planRun: failed,
      stageRun: failed.stageRuns[0],
      viewLogsTo,
      onViewLogs,
    });
    await userEvent.click(screen.getByRole("link", { name: "View logs" }));
    expect(onViewLogs).toHaveBeenCalledTimes(1);
  });

  it("is ignored on the run page, which reviews the stage", () => {
    renderAlert({
      surface: "run",
      planRun: failed,
      reviewStageTo,
      viewLogsTo,
    });
    expect(screen.queryByRole("link", { name: "View logs" })).toBeNull();
    expect(
      screen.getByRole("link", { name: "Review stage" })
    ).toBeInTheDocument();
  });
});

describe("StageAttentionAlert, failure", () => {
  it("shows the first line of output, the next step and the actions", async () => {
    const user = userEvent.setup();
    const onRunMigrationPlan = jest.fn();
    renderAlert({
      surface: "run",
      planRun: failed,
      onRunMigrationPlan,
      reviewStageTo,
    });

    expect(
      screen.getByRole("heading", { name: /Prepare proposal failed/ })
    ).toBeInTheDocument();
    const paragraphs = Array.from(alertBox().querySelectorAll("p")).map(
      (p) => p.textContent
    );
    expect(paragraphs).toEqual([
      "Error: Unable to resolve dependency tree.",
      "Fix the cause in the application repositories, then run the migration plan again.",
    ]);
    expect(screen.getByRole("link", { name: "Review stage" })).toHaveAttribute(
      "href",
      "/plan-runs/1/stages/1"
    );
    await user.click(
      screen.getByRole("button", { name: "Run migration plan" })
    );
    expect(onRunMigrationPlan).toHaveBeenCalledTimes(1);
  });

  it("keeps only the next step without output, and Review stage as a link", () => {
    renderAlert({
      surface: "run",
      planRun: planRun("Failed", [stage(1, "Migrate", "Failed")]),
      reviewStageTo,
    });

    expect(
      Array.from(alertBox().querySelectorAll("p")).map((p) => p.textContent)
    ).toEqual([
      "Fix the cause in the application repositories, then run the migration plan again.",
    ]);
    expect(screen.queryAllByRole("button")).toHaveLength(0);
    expect(
      screen.getByRole("link", { name: "Review stage" })
    ).toBeInTheDocument();
  });

  it("gives the run's own reason when no stage does, without the repository advice", () => {
    renderAlert({
      surface: "run",
      planRun: {
        ...planRun("Failed", [stage(1, "Migrate", "Failed")]),
        failureReason: 'AgentWorkflow "java-ee-to-quarkus" not found',
      },
      reviewStageTo,
    });

    expect(
      Array.from(alertBox().querySelectorAll("p")).map((p) => p.textContent)
    ).toEqual(['AgentWorkflow "java-ee-to-quarkus" not found']);
  });

  it("keeps a stage's own reason over the run's", () => {
    renderAlert({
      surface: "run",
      planRun: { ...failed, failureReason: "AgentRun deleted" },
      reviewStageTo,
    });

    expect(screen.queryByText("AgentRun deleted")).toBeNull();
    expect(
      screen.getByText("Error: Unable to resolve dependency tree.")
    ).toBeInTheDocument();
  });

  it("names the run when no stage failed", () => {
    renderAlert({
      surface: "run",
      planRun: planRun("Failed", [stage(1, "Migrate", "Succeeded")]),
      reviewStageTo,
      onRunMigrationPlan: jest.fn(),
    });

    expect(
      screen.getByRole("heading", { name: /Plan run failed/ })
    ).toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("shows the application's summary and evidence instead of the output", () => {
    renderAlert({
      surface: "application",
      planRun: failed,
      failureDetails: {
        summary: "Validation stopped after two integration tests failed.",
        evidence: ["InventoryRepositoryIT: expected 200, received 500"],
      },
    });

    expect(
      screen.getByText("Validation stopped after two integration tests failed.")
    ).toBeInTheDocument();
    expect(screen.getByRole("listitem")).toHaveTextContent(
      "InventoryRepositoryIT: expected 200, received 500"
    );
    expect(
      screen.queryByText("Error: Unable to resolve dependency tree.")
    ).not.toBeInTheDocument();
  });

  it("says what blocks a new run before the next step", () => {
    renderAlert({
      surface: "application",
      planRun: failed,
      failureDetails: { summary: "Validation failed." },
      restartBlockedReason: "Run #2 is already running for this application.",
      onRunMigrationPlan: jest.fn(),
    });

    expect(
      Array.from(alertBox().querySelectorAll("p")).map((p) => p.textContent)
    ).toEqual([
      "Validation failed.",
      "Before it can run again: Run #2 is already running for this application.",
      "Fix the cause in the application repositories, then run the migration plan again.",
    ]);
    // Still one alert.
    expect(document.querySelectorAll(".pf-v6-c-alert")).toHaveLength(1);
  });

  it("links the plan run when the failure names no stage", () => {
    const failedRun = planRun("Failed", [stage(1, "Migrate", "Succeeded")]);
    const { unmount } = renderAlert({
      surface: "application",
      planRun: failedRun,
      planRunTo: { to: "/plan-runs/1" },
    });
    expect(
      screen.getByRole("heading", { name: /Plan run failed/ })
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "View plan run" })).toHaveAttribute(
      "href",
      "/plan-runs/1"
    );
    unmount();

    renderAlert({
      surface: "application",
      planRun: failedRun,
      planRunTo: { to: "/plan-runs/1" },
      onRunMigrationPlan: jest.fn(),
    });
    // With a button, the link sits beside it as a link-variant button.
    expect(
      within(alertBox()).getByRole("link", { name: "View plan run" })
    ).toHaveClass("pf-v6-c-button", "pf-m-link");
  });

  it("omits paragraph 1 when the application reports no summary or evidence", () => {
    renderAlert({
      surface: "application",
      planRun: failed,
      failureDetails: { evidence: [] },
    });

    const body = alertBox().querySelector(".pf-v6-c-alert__description");
    expect(body?.querySelectorAll(".pf-v6-l-stack__item")).toHaveLength(1);
    expect(
      Array.from(alertBox().querySelectorAll("p")).map((p) => p.textContent)
    ).toEqual([
      "Fix the cause in the application repositories, then run the migration plan again.",
    ]);
  });
});

describe("StageAttentionAlert, one application of several", () => {
  it("names the application whose agent run waits, keeping the stage's decision", async () => {
    const onApprove = jest.fn();
    renderAlert({
      surface: "stage",
      planRun: awaiting,
      stageRun: awaiting.stageRuns[1],
      applicationName: "App 2",
      onApprove,
    });
    expect(
      screen.getByRole("heading", {
        name: "Warning alert: Prepare proposal needs approval for App 2",
      })
    ).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Approve and continue" })
    );
    await userEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Approve and continue",
      })
    );
    expect(onApprove).toHaveBeenCalledWith(awaiting.stageRuns[1]);
  });

  it("names the application whose agent run failed", () => {
    renderAlert({
      surface: "stage",
      planRun: failed,
      stageRun: failed.stageRuns[0],
      applicationName: "App 1",
    });
    expect(
      screen.getByRole("heading", {
        name: "Danger alert: Prepare proposal failed for App 1",
      })
    ).toBeInTheDocument();
  });
});

describe("StageAttentionAlert, live permission request", () => {
  // A stage in approve mode while its agent runs, on a real Hub.
  const running = planRun("Running", [
    stage(1, "Prepare proposal", "Running", { requiresApproval: true }),
    stage(2, "Migrate", "Pending"),
  ]);
  const runningOne = planRun(
    "Running",
    [stage(1, "Prepare proposal", "Running", { requiresApproval: true })],
    1
  );

  it("asks to let the agent go on with its action, and confirms first", async () => {
    const user = userEvent.setup();
    const onApprove = jest.fn().mockResolvedValue(undefined);
    renderAlert({
      surface: "stage",
      planRun: runningOne,
      stageRun: runningOne.stageRuns[0],
      permissionRequest: { id: "kperm-1", title: "shell · mvn verify" },
      viewLogsTo: { to: "?tab=logs" },
      onApprove,
    });

    expect(
      screen.getByRole("heading", {
        name: "Warning alert: Prepare proposal needs approval",
      })
    ).toBeInTheDocument();
    expect(alertBox()).toHaveTextContent(
      "Prepare proposal Agent asks for approval to continue with: shell · mvn verify. A request nobody answers in time is denied."
    );
    expect(screen.getByRole("link", { name: "View logs" })).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Reject" })
    ).not.toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: "Approve and continue" })
    );
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent(
      "Prepare proposal Agent continues with this action. It may ask again for its next one."
    );
    expect(dialog).not.toHaveTextContent("This decision applies");
    await user.click(
      within(dialog).getByRole("button", { name: "Approve and continue" })
    );
    expect(onApprove).toHaveBeenCalledWith(runningOne.stageRuns[0], "kperm-1");
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    );
  });

  it("says the agent asks to continue when the request names no action", () => {
    renderAlert({
      surface: "stage",
      planRun: runningOne,
      stageRun: runningOne.stageRuns[0],
      permissionRequest: { id: "kperm-1" },
      onApprove: jest.fn(),
    });
    expect(alertBox()).toHaveTextContent(
      "Prepare proposal Agent asks for approval to continue. A request nobody answers in time is denied."
    );
  });

  it("answers for the shown application only in a run on several", async () => {
    const user = userEvent.setup();
    renderAlert({
      surface: "stage",
      planRun: running,
      stageRun: running.stageRuns[0],
      applicationName: "App 2",
      permissionRequest: { id: "kperm-1", title: "shell · mvn verify" },
      onApprove: jest.fn(),
    });
    expect(
      screen.getByRole("heading", {
        name: "Warning alert: Prepare proposal needs approval for App 2",
      })
    ).toBeInTheDocument();
    await user.click(
      screen.getByRole("button", { name: "Approve and continue" })
    );
    expect(screen.getByRole("dialog")).toHaveTextContent(
      "Prepare proposal Agent continues with this action. It may ask again for its next one. This answers the request for App 2 only."
    );
  });

  it("counts the requests that wait, and moves to the next on request", async () => {
    const user = userEvent.setup();
    const onShowNext = jest.fn();
    const { rerender } = renderAlert({
      surface: "stage",
      planRun: runningOne,
      stageRun: runningOne.stageRuns[0],
      permissionRequest: {
        id: "kperm-1",
        title: "shell · mvn verify",
        waiting: { count: 2, onShowNext },
      },
      onApprove: jest.fn(),
    });
    expect(alertBox()).toHaveTextContent("2 more requests wait for approval.");
    await user.click(screen.getByRole("button", { name: "Show next request" }));
    expect(onShowNext).toHaveBeenCalledTimes(1);

    // In a run on several applications, whose they are.
    rerender(
      <MemoryRouter>
        <StageAttentionAlert
          surface="stage"
          planRun={running}
          stageRun={running.stageRuns[0]}
          applicationName="App 1"
          permissionRequest={{
            id: "kperm-1",
            waiting: {
              count: 1,
              applicationNames: ["App 2"],
              onShowNext,
            },
          }}
          onApprove={jest.fn()}
        />
      </MemoryRouter>
    );
    expect(alertBox()).toHaveTextContent(
      "1 more request waits for approval, from App 2."
    );
  });

  it("offers no next request when none waits", () => {
    renderAlert({
      surface: "stage",
      planRun: runningOne,
      stageRun: runningOne.stageRuns[0],
      permissionRequest: { id: "kperm-1", title: "shell · mvn verify" },
      onApprove: jest.fn(),
    });
    expect(alertBox()).not.toHaveTextContent(/wait(s)? for approval/);
    expect(
      screen.queryByRole("button", { name: "Show next request" })
    ).not.toBeInTheDocument();
  });

  describe("while its confirm is open", () => {
    const props = (
      permissionRequest?: StageAttentionAlertProps["permissionRequest"]
    ): StageAttentionAlertProps => ({
      surface: "stage",
      planRun: runningOne,
      stageRun: runningOne.stageRuns[0],
      permissionRequest,
      onApprove: jest.fn(),
    });
    const openConfirm = async (
      permissionRequest: StageAttentionAlertProps["permissionRequest"]
    ) => {
      const user = userEvent.setup();
      const alertProps = props(permissionRequest);
      const view = render(
        <MemoryRouter>
          <StageAttentionAlert {...alertProps} />
        </MemoryRouter>
      );
      await user.click(
        screen.getByRole("button", { name: "Approve and continue" })
      );
      expect(screen.getByRole("dialog")).toBeVisible();
      return { user, view, onApprove: alertProps.onApprove as jest.Mock };
    };

    it("closes when another request shows, and approves that one only from its own confirm", async () => {
      const { user, view } = await openConfirm({
        id: "kperm-1",
        title: "shell · mvn verify",
      });

      // kperm-1 closed elsewhere; the agent's next request shows.
      const next = props({ id: "kperm-2", title: "shell · rm -rf" });
      view.rerender(
        <MemoryRouter>
          <StageAttentionAlert {...next} />
        </MemoryRouter>
      );
      await waitFor(() =>
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
      );
      expect(next.onApprove).not.toHaveBeenCalled();
      expect(alertBox()).toHaveTextContent("shell · rm -rf");

      await user.click(
        screen.getByRole("button", { name: "Approve and continue" })
      );
      await user.click(
        within(screen.getByRole("dialog")).getByRole("button", {
          name: "Approve and continue",
        })
      );
      expect(next.onApprove).toHaveBeenCalledWith(
        runningOne.stageRuns[0],
        "kperm-2"
      );
    });

    it("closes when its request closes and the stage still waits", async () => {
      const { view } = await openConfirm({ id: "kperm-1" });

      // The alert stays for the stage itself, which waits for approval.
      const waiting = planRun(
        "AwaitingApproval",
        [
          stage(1, "Prepare proposal", "AwaitingApproval", {
            requiresApproval: true,
          }),
        ],
        1
      );
      const onApprove = jest.fn();
      view.rerender(
        <MemoryRouter>
          <StageAttentionAlert
            surface="stage"
            planRun={waiting}
            stageRun={waiting.stageRuns[0]}
            onApprove={onApprove}
          />
        </MemoryRouter>
      );
      await waitFor(() =>
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
      );
      expect(onApprove).not.toHaveBeenCalled();
    });
  });

  it("shows nothing for the running stage without a request", () => {
    const { container } = renderAlert({
      surface: "stage",
      planRun: running,
      stageRun: running.stageRuns[0],
      onApprove: jest.fn(),
    });
    expect(container).toBeEmptyDOMElement();
  });
});

describe("StageAttentionAlert, pending stage", () => {
  it("is a plain info title on the stage page", () => {
    renderAlert({
      surface: "stage",
      planRun: awaiting,
      stageRun: awaiting.stageRuns[0],
    });

    expect(
      screen.getByRole("heading", {
        name: /This stage starts after Prepare proposal is approved\./,
      })
    ).toBeInTheDocument();
    expect(alertBox()).toHaveClass("pf-m-info", "pf-m-plain");
  });

  it("waits for the previous stage to finish where approvals are live", () => {
    // A real Hub: the next stage starts when the previous one succeeds.
    withCapabilities({ stageApproval: false });
    const running = planRun("Running", [
      stage(1, "Prepare proposal", "Running", { requiresApproval: true }),
      stage(2, "Migrate", "Pending"),
    ]);
    renderAlert({
      surface: "stage",
      planRun: running,
      stageRun: running.stageRuns[1],
    });
    expect(
      screen.getByRole("heading", {
        name: /This stage starts after Prepare proposal finishes\./,
      })
    ).toBeInTheDocument();
  });

  it("renders nothing when nothing needs attention", () => {
    const wrapper = jest.fn((alert: React.ReactElement) => (
      <section>{alert}</section>
    ));
    const { container } = renderAlert({
      surface: "run",
      planRun: planRun("Running", [stage(1, "Migrate", "Running")]),
      wrapper,
    });
    expect(container).toBeEmptyDOMElement();
    expect(wrapper).not.toHaveBeenCalled();
  });

  it("places the alert in the caller's wrapper when it shows", () => {
    const { container } = renderAlert({
      surface: "run",
      planRun: failed,
      wrapper: (alert) => <section id="attention">{alert}</section>,
    });
    expect(container.querySelector("#attention .pf-v6-c-alert")).toHaveClass(
      "pf-m-danger"
    );
  });
});

describe("LiveSessionAlert", () => {
  const notice = (
    problem: "lost" | "denying",
    overrides: { applicationName?: string; applicationCount?: number } = {}
  ) => ({
    problem,
    isReconnecting: false,
    onReconnect: jest.fn(),
    ...overrides,
  });

  it("names the one application whose session has the problem", () => {
    render(
      <LiveSessionAlert
        notice={notice("lost", {
          applicationName: "App 2",
          applicationCount: 1,
        })}
      />
    );
    expect(
      screen.getByRole("heading", {
        name: "Warning alert: Live session lost for App 2",
      })
    ).toBeVisible();
    expect(
      screen.getByText(
        "This page lost the agent's live session. The agent's requests are denied until this page reconnects."
      )
    ).toBeVisible();
  });

  it("speaks of every application whose session has the problem", () => {
    const { rerender } = render(
      <LiveSessionAlert notice={notice("lost", { applicationCount: 2 })} />
    );
    expect(
      screen.getByRole("heading", { name: "Warning alert: Live session lost" })
    ).toBeVisible();
    expect(
      screen.getByText(
        "This page lost the live sessions of the agents of 2 applications. Their requests are denied until this page reconnects."
      )
    ).toBeVisible();

    rerender(
      <LiveSessionAlert notice={notice("denying", { applicationCount: 3 })} />
    );
    expect(
      screen.getByText(
        "Requests of the agents of 3 applications closed without an answer. Their requests are denied until this page reconnects."
      )
    ).toBeVisible();
  });
});
