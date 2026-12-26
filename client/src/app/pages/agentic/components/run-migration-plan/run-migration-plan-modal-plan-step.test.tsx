import userEvent from "@testing-library/user-event";

import { agenticError } from "@app/test-config/agentic-stubs";
import { screen, waitFor, within } from "@app/test-config/test-utils";

import {
  billing,
  branchField,
  branchValue,
  choosePlan,
  choosePlanForAll,
  claimsAdjuster,
  dialog,
  expectNextDisabled,
  expectNextEnabled,
  footerLines,
  inventory,
  liftPlan,
  nextButton,
  ownViews,
  plan,
  planForAllMenu,
  planMenu,
  planRadio,
  planRef,
  planSelect,
  reasonOf,
  renderDialog,
  rowNamed,
  rowNames,
  runFromSkills,
  serve,
  springPlan,
  startRuns,
  stepNames,
  toApplications,
  toSkills,
  waitForPlanSelect,
  waitForRows,
  waitForStep,
} from "./run-migration-plan-modal.helpers";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);
jest.mock("react-router", () => jest.requireActual("react-router"));

const BY_APPLICATION = ["Migration plan", "Applications", "Skills", "Review"];
const ONE_PLAN = ["Migration plan", "Skills", "Review"];
const noPlan = "Assign one plan to all applications: Select a plan";

const goBack = () =>
  userEvent.click(within(dialog()).getByRole("button", { name: "Back" }));
const closed = () =>
  waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
const plansOf = (starts: { applicationId: number; workflowRef: string }[]) =>
  Object.fromEntries(
    starts.map(({ applicationId, workflowRef }) => [applicationId, workflowRef])
  );

describe("RunMigrationPlanModal, the first step for several applications", () => {
  it("opens with nothing chosen, and waits for a choice", async () => {
    // Archive has a target profile that leads to the plan, but it cannot run.
    serve({ migrations: { ...ownViews, 2: ownViews[1] } });
    renderDialog(inventory);
    expect(await planRadio("Assign plans")).not.toBeChecked();
    expect(await planRadio("Assign one plan")).not.toBeChecked();
    expect(within(dialog()).getByText("6 applications")).toBeInTheDocument();
    expect(stepNames()).toEqual(ONE_PLAN);
    // Looking at the plans chooses nothing.
    await userEvent.click(planForAllMenu());
    const options = await screen.findAllByRole("option");
    expect(options.map(({ textContent }) => textContent)).toEqual([
      `${plan.name}Applies to 3 of 6 applications`,
      `${liftPlan.name}Applies to 2 of 6 applications`,
      `${springPlan.name}Applies to 0 of 6 applications`,
    ]);
    await userEvent.keyboard("{Escape}");
    expect(planForAllMenu()).toHaveAccessibleName(noPlan);
    expect(await planRadio("Assign one plan")).not.toBeChecked();
    expectNextDisabled();
    expect(footerLines()).toEqual([]);
  });

  it("goes on to the applications for plans of their own", async () => {
    serve({ migrations: ownViews });
    renderDialog(inventory);
    await userEvent.click(await planRadio("Assign plans"));
    expect(stepNames()).toEqual(BY_APPLICATION);
    // Not named for a plan: each application still gets its own.
    expect(branchValue()).toMatch(/^konveyor\/migration-\d{8}-\d{6}$/);
    await userEvent.clear(branchField());
    await waitFor(expectNextDisabled);
    await userEvent.type(branchField(), "konveyor/mine");
    await waitFor(expectNextEnabled);
    await userEvent.click(nextButton());
    await waitForRows();
    expect(within(dialog()).queryByRole("textbox")).toBeNull();
    await choosePlan("Claims Intake", liftPlan.name);

    await goBack();
    expect(await planRadio("Assign plans")).toBeChecked();
    expect(branchValue()).toBe("konveyor/mine");
    await userEvent.click(nextButton());
    await waitForRows();
    expect(planMenu("Claims Intake")).toHaveTextContent(liftPlan.name);
  });

  it("refuses the source branch of an application as the target branch", async () => {
    serve({ migrations: ownViews });
    renderDialog(inventory);
    await choosePlanForAll(plan.name);
    await waitFor(expectNextEnabled);
    await userEvent.clear(branchField());
    await userEvent.type(branchField(), "main");
    await waitFor(() =>
      expect(nextButton()).toHaveAccessibleDescription(
        /^This is the source branch of 3 of the applications, Billing among them\./
      )
    );
    expectNextDisabled();
    await userEvent.type(branchField(), "tenance");
    await waitFor(expectNextEnabled);
  });

  it("runs one plan for every application that can run", async () => {
    const starts = serve({ migrations: ownViews });
    renderDialog(inventory);
    await toApplications();
    // Another plan, chosen for one application before that.
    await choosePlan("Claims Adjuster", liftPlan.name);
    await goBack();
    await choosePlanForAll(springPlan.name);
    expect(await planRadio("Assign one plan")).toBeChecked();
    expect(stepNames()).toEqual(ONE_PLAN);
    await waitFor(() =>
      expect(branchValue()).toMatch(/^konveyor\/spring-boot-3-\d{8}-\d{6}$/)
    );
    const branch = branchValue();
    await toSkills();
    expect(
      await within(dialog()).findByText("4 of 6 applications, 1 skill")
    ).toBeVisible();
    await runFromSkills();
    await closed();
    // Not Archive, which is blocked, nor Orders, which has a run in progress.
    expect(plansOf(starts)).toEqual({
      1: springPlan.id,
      3: springPlan.id,
      4: springPlan.id,
      6: springPlan.id,
    });
    expect(starts[0].targetBranch).toBe(branch);
  });

  it("keeps nothing of one plan for all when the choice changes", async () => {
    const starts = serve({ migrations: ownViews });
    renderDialog(inventory);
    await choosePlanForAll(springPlan.name);
    await toSkills();
    await goBack();
    await userEvent.click(await planRadio("Assign plans"));
    expect(planForAllMenu()).toHaveAccessibleName(noPlan);
    expect(stepNames()).toEqual(BY_APPLICATION);
    // Skills was open before, but now the applications come first.
    expect(
      within(dialog()).getByRole("button", { name: "Skills" })
    ).toBeDisabled();
    await waitFor(() => expect(branchValue()).toMatch(/^konveyor\/migration-/));
    await userEvent.click(await planRadio("Assign one plan"));
    expectNextDisabled();

    await toApplications();
    expect(planMenu("Ledger")).toHaveTextContent("Assign a plan");
    await startRuns();
    await closed();
    expect(plansOf(starts)).toEqual({ 1: plan.id });
  });

  it("says when none of the applications will run on the plan, and why", async () => {
    const preflightReason = "The server blocks it.";
    serve({ migrations: { 1: { preflight: "blocked", preflightReason } } });
    renderDialog(
      inventory.filter(({ name }) =>
        ["Archive", "Billing", "Orders"].includes(name)
      )
    );
    await planRadio("Assign one plan");
    const cannotRun = { name: "3 applications will not run" };
    expect(within(dialog()).queryByRole("button", cannotRun)).toBeNull();
    await choosePlanForAll(plan.name);
    expectNextDisabled();
    expect(footerLines()).toEqual(["None of the applications will run."]);
    await userEvent.click(within(dialog()).getByRole("button", cannotRun));
    expect(
      within(dialog())
        .getAllByRole("row")
        .slice(1)
        .map(({ textContent }) => textContent)
    ).toEqual([
      "ArchiveNo source repository",
      "OrdersRun in progress",
      `Billing${preflightReason}`,
    ]);
  });

  it("lists the applications that did not start on the one plan, and retries them", async () => {
    let isRefused = true;
    const starts = serve({
      start: ({ applicationId }) =>
        isRefused && applicationId === 4
          ? agenticError(403, "exceeded quota")
          : { name: `run-${applicationId}` },
    });
    renderDialog(inventory);
    await choosePlanForAll(springPlan.name);
    const branch = branchValue();
    await startRuns();
    await within(dialog()).findByText("1 application was not started");
    // Some started: the choices of the first step stay.
    expect(stepNames()).toEqual(["Applications", "Review"]);
    expect(
      within(dialog()).getByRole("group", { name: "Target branch" })
    ).toHaveTextContent(branch);
    expect(rowNames()).toEqual(["Claims Adjuster"]);
    expect(rowNamed("Claims Adjuster")).toHaveTextContent(springPlan.name);
    expect(await reasonOf("Claims Adjuster")).toMatch(/exceeded quota/);
    isRefused = false;
    await startRuns();
    await closed();
    expect(starts.map(({ applicationId }) => applicationId).sort()).toEqual([
      1, 3, 4, 4, 6,
    ]);
  });

  it("can take another plan for all when nothing started", async () => {
    let isRefused = true;
    const starts = serve({
      start: ({ applicationId }) =>
        isRefused
          ? agenticError(403, "exceeded quota")
          : { name: `run-${applicationId}` },
    });
    renderDialog(inventory);
    await choosePlanForAll(springPlan.name);
    await startRuns();
    await within(dialog()).findByText("4 applications were not started");
    expect(stepNames()).toEqual(BY_APPLICATION);
    await goBack();
    await choosePlanForAll(liftPlan.name);
    await userEvent.click(nextButton());
    await waitForStep("Applications");
    isRefused = false;
    await startRuns();
    await closed();
    expect(plansOf(starts.slice(4))).toEqual({
      1: liftPlan.id,
      3: liftPlan.id,
      4: liftPlan.id,
      6: liftPlan.id,
    });
  });
});

describe("RunMigrationPlanModal, the first step for one application", () => {
  it("fills in the only plan its target profiles lead to", async () => {
    const starts = serve({ migrations: ownViews });
    renderDialog([billing]);
    await waitForPlanSelect();
    await waitFor(() => expect(planSelect()).toHaveTextContent(plan.name));
    expect(stepNames()).toEqual(ONE_PLAN);
    expect(within(dialog()).getByText("Billing")).toBeInTheDocument();
    expect(
      within(dialog()).queryByRole("heading", { name: /alert:/ })
    ).toBeNull();
    expect(branchField()).not.toHaveAccessibleDescription();
    await startRuns();
    await closed();
    expect(starts).toEqual([
      expect.objectContaining({
        applicationId: billing.id,
        workflowRef: plan.id,
        targetBranch: expect.stringMatching(/^konveyor\/java-ee-to-quarkus-/),
      }),
    ]);
  });

  it("says when its plan already migrated it", async () => {
    serve({
      migrations: {
        1: {
          ...ownViews[1],
          planRun: { id: "r1", name: "r1" },
          planRunPlan: planRef,
          runPhase: "Succeeded",
        },
      },
    });
    renderDialog([billing]);
    expect(
      await within(dialog()).findByRole("heading", {
        name: /Migrated by its plan/,
      })
    ).toBeInTheDocument();
    expectNextEnabled();
  });

  it("refuses its source branch in the target branch field alone", async () => {
    serve({ migrations: ownViews });
    renderDialog([billing]);
    await waitForPlanSelect();
    await waitFor(expectNextEnabled);
    await userEvent.clear(branchField());
    await userEvent.type(branchField(), "main");
    await waitFor(() =>
      expect(branchField()).toHaveAccessibleDescription(
        /^This is the source branch of Billing\./
      )
    );
    expectNextDisabled();
    expect(
      within(dialog()).queryByRole("heading", { name: /alert:/ })
    ).toBeNull();
  });

  it("says that its run pushes to a branch of its own on a shared repository", async () => {
    serve({ migrations: ownViews });
    renderDialog([claimsAdjuster]);
    await waitForPlanSelect();
    expect(branchField()).toHaveAccessibleDescription(
      /^Other applications share this repository/
    );
  });

  it.each([
    ["Archive", "Blocked", "No source repository"],
    ["Orders", "Run in progress", /java-ee-to-quarkus-x7k2p/],
    [
      "Ledger",
      "Not configured",
      "None of its target profiles uses a migration plan.",
    ],
  ])("says what stands in the way of %s", async (name, title, reason) => {
    serve({ migrations: ownViews });
    renderDialog(inventory.filter((application) => application.name === name));
    await waitForPlanSelect();
    expect(
      within(dialog()).getByRole("heading", { name: new RegExp(title) })
    ).toBeInTheDocument();
    expect(within(dialog()).getByText(reason)).toBeInTheDocument();
    expectNextDisabled();
  });
});
