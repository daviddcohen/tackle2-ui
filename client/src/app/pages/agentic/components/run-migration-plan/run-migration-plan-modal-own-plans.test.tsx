import userEvent from "@testing-library/user-event";

import { ResolvePlanSkillsRequest } from "@app/agentic";
import { stubAgentic } from "@app/test-config/agentic-stubs";
import { recordProposedRequests } from "@app/test-config/agentic-stubs/proposed-requests";
import {
  withCapabilities,
  withoutCapabilities,
} from "@app/test-config/capabilities";
import { screen, waitFor, within } from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import {
  billing,
  branchField,
  branchValue,
  checkboxOf,
  choosePlan,
  claimsAdjuster,
  claimsIntake,
  dialog,
  expandPlan,
  expectNextDisabled,
  footerLines,
  includeBox,
  inventory,
  ledger,
  liftPlan,
  liftRef,
  migrator,
  nextButton,
  ordersRun,
  ownViews,
  pickOption,
  plan,
  planMenu,
  planQuestion,
  planSelect,
  planSkills,
  quarkus,
  reasonOf,
  renderDialog,
  rowNamed,
  rowNames,
  runButton,
  runFromSkills,
  selectAll,
  selectPlan,
  serve,
  servePlansUnlisted,
  springPlan,
  startRuns,
  statusOf,
  stepNames,
  table,
  targetProfileField,
  toApplications,
  toReview,
  toSkills,
  toggleFilter,
  waitForPlanSelect,
  waitForStep,
} from "./run-migration-plan-modal.helpers";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);
jest.mock("react-router", () => jest.requireActual("react-router"));

const assignAPlan = "Assign a plan";
const openJdk17 = {
  ...quarkus,
  targetProfile: { id: 17, name: "OpenJDK 17" },
  plan: liftRef,
};
const openJdk21 = {
  ...openJdk17,
  targetProfile: { id: 12, name: "OpenJDK 21" },
};

const tickedPlanMenu = () =>
  within(dialog()).getByRole("button", { name: "Assign migration plan" });

/** Opens the dialog and waits until Billing's plan is filled in. */
const openWizard = async (migrations = ownViews) => {
  const starts = serve({ migrations });
  const opened = renderDialog(inventory);
  await toApplications();
  await waitFor(() => expect(planMenu("Billing")).toHaveTextContent(plan.name));
  return { ...opened, starts };
};

describe("RunMigrationPlanModal, each application with its own plan", () => {
  it("fills in only a plan that needs no choice, and lists what needs one first", async () => {
    await openWizard({
      ...ownViews,
      6: {
        migrationPaths: [quarkus],
        preflight: "reviewRequired",
        preflightReason: "Confirm the migration target.",
      },
    });
    const order = [
      "Claims Adjuster",
      "Claims Intake",
      "Ledger",
      "Orders",
      "Billing",
      "Archive",
    ];
    expect(rowNames()).toEqual(order);
    // Several plans, a review, a run in progress: never filled in.
    for (const [name, status] of [
      ["Claims Intake", undefined],
      ["Ledger", "Review before start"],
      ["Orders", "Run in progress"],
    ] as const) {
      expect(planMenu(name)).toHaveTextContent(assignAPlan);
      expect(statusOf(name)).toBe(status);
    }
    expect(
      within(rowNamed("Archive")).queryByRole("button", {
        name: /^Migration plan for/,
      })
    ).toBeNull();
    for (const header of within(table()).getAllByRole("columnheader")) {
      expect(header).not.toHaveAttribute("aria-sort", "ascending");
    }
    await choosePlan("Claims Intake", liftPlan.name);
    expect(
      within(dialog()).getByText(
        "2 of 6 applications have a migration plan and will run."
      )
    ).toBeInTheDocument();
    // The rows stay where they were.
    expect(rowNames()).toEqual(order);
  });

  it("moves an application that got a plan below those without one on a step change", async () => {
    await openWizard();
    await choosePlan("Claims Adjuster", liftPlan.name);
    expect(rowNames()[0]).toBe("Claims Adjuster");
    await userEvent.click(
      within(dialog()).getByRole("button", { name: "Back" })
    );
    await toApplications();
    expect(rowNames()).toEqual([
      "Claims Intake",
      "Ledger",
      "Orders",
      "Billing",
      "Claims Adjuster",
      "Archive",
    ]);
  });

  it("asks on Next while applications have no plan, and shows them on Go back", async () => {
    await openWizard();
    expect(
      within(dialog()).getByRole("button", { name: "Skills" })
    ).toBeDisabled();
    await choosePlan("Claims Adjuster", liftPlan.name);
    await toggleFilter("Archetype", "Java EE");
    expect(rowNames()).toEqual(["Claims Intake", "Billing", "Claims Adjuster"]);
    await userEvent.click(
      within(table()).getByRole("button", { name: "Application" })
    );
    expect(rowNames()).toEqual(["Billing", "Claims Adjuster", "Claims Intake"]);

    await userEvent.click(nextButton());
    expect(planQuestion()).toHaveAccessibleName(
      "3 applications have no plan assigned"
    );
    await userEvent.click(screen.getByRole("button", { name: "Go back" }));
    expect(planQuestion()).toBeNull();
    expect(rowNames()).toEqual([
      "Claims Intake",
      "Ledger",
      "Orders",
      "Billing",
      "Claims Adjuster",
      "Archive",
    ]);

    await userEvent.click(nextButton());
    await userEvent.click(
      screen.getByRole("button", { name: "Continue with 2 applications" })
    );
    await waitForStep("Skills");
  });

  it("goes on without asking when only blocked applications have no plan", async () => {
    await openWizard();
    for (const name of ["Claims Adjuster", "Claims Intake"]) {
      await choosePlan(name, liftPlan.name);
    }
    await choosePlan("Ledger", springPlan.name);
    await choosePlan("Orders", plan.name);
    await userEvent.click(nextButton());
    expect(planQuestion()).toBeNull();
    await waitForStep("Skills");
  });

  it("runs each application on its plan, target profile and skills", async () => {
    const { starts, notifications } = await openWizard({
      ...ownViews,
      3: { migrationPaths: [quarkus, openJdk17, openJdk21] },
    });
    const resolves: ResolvePlanSkillsRequest[] = [];
    stubAgentic(server, {
      planSkillsResolve: (request) => {
        resolves.push(request);
        return planSkills;
      },
    });
    await choosePlan("Claims Intake", liftPlan.name);
    await choosePlan("Claims Adjuster", liftPlan.name);
    await toSkills();
    // Both reach the plan by two target profiles: none guessed.
    expect(targetProfileField()).toHaveTextContent("None");
    await userEvent.click(targetProfileField());
    await pickOption("OpenJDK 17");
    // Claims Intake does not have this one and keeps the first.
    await userEvent.click(targetProfileField());
    await pickOption("Java 8");
    // The skills shown are those of the target profiles chosen.
    await waitFor(() =>
      expect(resolves.at(-1)?.applications).toEqual([
        { id: 4, targetProfile: { id: 32 } },
        { id: 3, targetProfile: { id: 17 } },
      ])
    );
    await userEvent.click(await includeBox(liftPlan.name));
    await expandPlan(plan.name);
    expect(await includeBox(plan.name)).toBeChecked();
    await runFromSkills();
    await waitFor(() => expect(starts).toHaveLength(3));
    const sent = (id: number) =>
      starts.find(({ applicationId }) => applicationId === id);
    expect(sent(1)).toMatchObject({
      workflowRef: plan.id,
      targetProfile: { id: 11 },
      archetype: { id: 1 },
    });
    expect(sent(1)).not.toHaveProperty("excludedSkills");
    expect(sent(3)).toMatchObject({
      workflowRef: liftPlan.id,
      targetProfile: { id: 17 },
      archetype: { id: 1 },
      excludedSkills: ["jakarta"],
    });
    expect(sent(4)).toMatchObject({
      workflowRef: liftPlan.id,
      targetProfile: { id: 32 },
      archetype: { id: 3 },
      excludedSkills: ["jakarta"],
    });
    await waitFor(() =>
      expect(notifications.pushNotification).toHaveBeenCalledWith({
        title: "3 runs of 2 migration plans started",
        variant: "success",
      })
    );
  });

  it("proposes the plan and the target profile of the latest run, and runs with None instead", async () => {
    const starts = serve({
      migrations: {
        4: {
          ...ownViews[4],
          planRun: { id: "r4", name: "r4" },
          planRunPlan: liftRef,
          runPhase: "Failed",
        },
      },
    });
    stubAgentic(server, {
      planRuns: [
        {
          ...ordersRun,
          name: "r4",
          plan: liftRef,
          application: claimsAdjuster,
          status: "Failed",
          targetProfile: { id: 32, name: "Java 8" },
        },
      ],
    });
    renderDialog([claimsAdjuster]);
    await waitForPlanSelect();
    await waitFor(() => expect(planSelect()).toHaveTextContent(liftPlan.name));
    await toSkills();
    expect(targetProfileField()).toHaveTextContent("Java 8");
    await userEvent.click(targetProfileField());
    await pickOption("None");
    await runFromSkills();
    await waitFor(() => expect(starts).toHaveLength(1));
    expect(starts[0]).toMatchObject({
      workflowRef: liftPlan.id,
      targetProfile: null,
    });
  });

  it("runs a not configured application on any plan, with no target profile", async () => {
    const starts = serve({ migrations: ownViews });
    renderDialog([ledger]);
    await waitForPlanSelect();
    expectNextDisabled();
    await selectPlan(springPlan.name);
    await startRuns();
    await waitFor(() => expect(starts).toHaveLength(1));
    expect(starts[0]).toMatchObject({
      workflowRef: springPlan.id,
      targetProfile: null,
    });
  });

  it("does not offer a plan applied with kubectl", async () => {
    serve({ migrations: ownViews });
    servePlansUnlisted();
    renderDialog([billing]);
    await userEvent.click(await waitForPlanSelect());
    const options = await screen.findAllByRole("option");
    expect(options.map(({ textContent }) => textContent)).toEqual([
      "No migration plans yet",
    ]);
  });

  it("gives the ticked applications a plan", async () => {
    await openWizard();
    expect(statusOf("Ledger")).toBe("Not configured");
    expect(await reasonOf("Ledger")).toBe(
      "None of its target profiles uses a migration plan."
    );
    // Neither the run in progress nor the blocked row.
    await selectAll("Select all (4 items)");
    expect(checkboxOf("Orders")).not.toBeChecked();
    await userEvent.click(tickedPlanMenu());
    await pickOption(`${liftPlan.name} Applies to 2 of 4 selected`);
    expect(planMenu("Claims Intake")).toHaveTextContent(liftPlan.name);
    expect(planMenu("Claims Adjuster")).toHaveTextContent(liftPlan.name);
    expect(planMenu("Billing")).toHaveTextContent(plan.name);
    // Those still without a plan come first. Of them only the ticked one stays
    // ticked, for the next choice.
    expect(rowNames().slice(0, 2)).toEqual(["Ledger", "Orders"]);
    expect(within(dialog()).getByText("1 selected")).toBeInTheDocument();
    expect(checkboxOf("Ledger")).toBeChecked();

    await selectAll("Select all (4 items)");
    await userEvent.click(tickedPlanMenu());
    await pickOption("Show all plans");
    await pickOption(springPlan.name);
    for (const name of [
      "Billing",
      "Claims Intake",
      "Claims Adjuster",
      "Ledger",
    ]) {
      expect(planMenu(name)).toHaveTextContent(springPlan.name);
    }
    expect(planMenu("Orders")).toHaveTextContent(assignAPlan);
  });

  it("takes a plan back with None", async () => {
    await openWizard();
    await choosePlan("Billing", "None");
    expect(planMenu("Billing")).toHaveTextContent(assignAPlan);
    await userEvent.click(planMenu("Billing"));
    await screen.findByRole("option", { name: plan.name });
    expect(screen.queryByRole("option", { name: "None" })).toBeNull();
    await userEvent.keyboard("{Escape}");
    await choosePlan("Claims Intake", plan.name);
    await userEvent.click(nextButton());
    // Billing, with Claims Adjuster, Ledger and Orders.
    expect(planQuestion()).toHaveAccessibleName(/4 applications/);
  });

  it("gives no plan to a ticked application the filters hide", async () => {
    await openWizard();
    await userEvent.click(checkboxOf("Claims Intake"));
    await userEvent.click(checkboxOf("Claims Adjuster"));
    await toggleFilter("Archetype", "Legacy Java");
    expect(rowNames()).toEqual(["Claims Adjuster"]);
    await userEvent.click(tickedPlanMenu());
    await pickOption(liftPlan.name);
    await toggleFilter("Archetype", "Legacy Java");
    expect(planMenu("Claims Adjuster")).toHaveTextContent(liftPlan.name);
    expect(planMenu("Claims Intake")).toHaveTextContent(assignAPlan);
    expect(checkboxOf("Claims Intake")).toBeChecked();
  });

  it("blocks an application whose plan can run no more, until it gets another", async () => {
    const { refetch } = await openWizard();
    const bare = { id: "bare", name: "Bare" };
    stubAgentic(server, {
      agents: [migrator, { ...migrator, ...bare, model: { id: "", name: "" } }],
      plans: [
        { ...plan, stages: [{ ...plan.stages[0], agent: bare }] },
        springPlan,
        liftPlan,
      ],
    });
    await refetch();
    await waitFor(() => expect(statusOf("Billing")).toBe("Blocked"));
    expect(await reasonOf("Billing")).toMatch(/The agent Bare has no model\./);
    expectNextDisabled();
    expect(footerLines()[0]).toBe(
      "Assign a migration plan to at least one application."
    );
    await choosePlan("Billing", "Show all plans");
    await pickOption(liftPlan.name);
    expect(statusOf("Billing")).toBeUndefined();
  });

  it("names the branch for the application's plan, until the user edits it", async () => {
    serve({ migrations: ownViews });
    renderDialog([claimsIntake]);
    await selectPlan(plan.name);
    await waitFor(() =>
      expect(branchValue()).toMatch(
        /^konveyor\/java-ee-to-quarkus-\d{8}-\d{6}$/
      )
    );
    const stamp = branchValue().slice(-15);
    await selectPlan(liftPlan.name);
    await waitFor(() =>
      expect(branchValue()).toBe(`konveyor/java-lift-and-shift-${stamp}`)
    );
    await userEvent.type(branchField(), "-x");
    await selectPlan(plan.name);
    expect(planSelect()).toHaveTextContent(plan.name);
    expect(branchValue()).toBe(`konveyor/java-lift-and-shift-${stamp}-x`);
  });

  it("has a Skills step for a target profile to choose where no skill can be excluded", async () => {
    withCapabilities({ skillExclusions: false });
    serve({ migrations: ownViews });
    renderDialog([claimsAdjuster]);
    await selectPlan(plan.name);
    expect(stepNames()).toEqual(["Migration plan", "Review"]);
    await selectPlan(liftPlan.name);
    expect(stepNames()).toEqual(["Migration plan", "Skills", "Review"]);
    await toSkills();
    expect(targetProfileField()).toHaveTextContent("None");
    expect(screen.queryByRole("checkbox", { name: /^Include/ })).toBeNull();
  });

  it("asks for no proposed route and sends no proposed field, with every capability off", async () => {
    withoutCapabilities();
    const proposed = recordProposedRequests(server);
    const starts = serve({ migrations: ownViews });
    stubAgentic(server, {
      agents: [{ ...migrator, skills: [{ id: "jakarta", name: "Jakarta" }] }],
      skills: [
        {
          id: "jakarta",
          name: "Jakarta EE namespace migration",
          description: "",
          sourceType: "inline",
          loadPolicy: "skill",
        },
      ],
      skillCollections: [],
    });
    renderDialog(inventory);
    await toApplications();
    await waitFor(() =>
      expect(statusOf("Archive")).toBe("No source repository")
    );
    // Nothing to propose a plan from, so nothing is "Not configured".
    expect(planMenu("Billing")).toHaveTextContent(assignAPlan);
    expect(statusOf("Ledger")).toBeUndefined();
    await choosePlan("Ledger", springPlan.name);
    // Nothing to change about the skills: Review follows, and names them.
    expect(stepNames()).toEqual(["Migration plan", "Applications", "Review"]);
    await toReview();
    expect(
      await within(dialog()).findByText("Jakarta EE namespace migration")
    ).toBeInTheDocument();
    await userEvent.click(runButton());
    await waitFor(() => expect(starts).toHaveLength(1));
    expect(starts[0].workflowRef).toBe(springPlan.id);
    for (const field of ["targetProfile", "archetype", "excludedSkills"]) {
      expect(starts[0]).not.toHaveProperty(field);
    }
    proposed.stop();
    expect(proposed.sent).toEqual([]);
  });
});
