import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw/http";
import { Location } from "react-router";

import { DevPaths } from "@app/Paths";
import { PlanRun } from "@app/agentic";
import { hub } from "@app/api/rest";
import { startedRunsState } from "@app/pages/agentic/plan-runs/plan-runs-paths";
import { agenticError, stubAgentic } from "@app/test-config/agentic-stubs";
import { screen, waitFor, within } from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import {
  billing,
  branchField,
  checkboxOf,
  choosePlan,
  choosePlanForAll,
  claimsIntake,
  dialog,
  expandPlan,
  expectNextDisabled,
  expectNextEnabled,
  expectRunEnabled,
  footerLines,
  includeBox,
  inventory,
  ledger,
  liftPlan,
  nextButton,
  ordersRun,
  ownViews,
  pickOption,
  plan,
  planRef,
  reasonOf,
  renderDialog,
  rowNamed,
  rowNames,
  runButton,
  runFromSkills,
  selectPlan,
  serve,
  springPlan,
  startRuns,
  statusOf,
  targetProfileField,
  toApplications,
  toGivenApplications,
  toReview,
  toSkills,
  toggleFilter,
  waitForRows,
} from "./run-migration-plan-modal.helpers";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);
jest.mock("react-router", () => jest.requireActual("react-router"));

const quota = () => agenticError(403, "exceeded quota: agentic-runs");
const closed = () =>
  waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
const expectPlanRunsList = ({ pathname, search, state }: Location) => {
  expect(`${pathname}${search}`).toBe(DevPaths.planRuns);
  expect(state).toEqual(startedRunsState);
};
const applicationsOf = (starts: { applicationId: number }[]) =>
  starts.map(({ applicationId }) => applicationId).sort((a, b) => a - b);

/**
 * The Hub gives no answer for Billing and Ledger; it did create Billing's
 * run, which has failed by the time the runs are read again.
 */
const serveUnanswered = () => {
  const created: PlanRun[] = [];
  let isDown = true;
  const starts = serve({
    start: ({ applicationId, targetBranch, startLabel }) => {
      if (!isDown) return { name: `run-${applicationId}` };
      if (applicationId === 1) {
        created.push({
          ...ordersRun,
          name: "lost-1",
          application: { id: 1, name: "Billing" },
          status: "Failed",
          targetBranch,
          startLabel,
        });
      }
      return agenticError(504, "upstream timed out");
    },
  });
  stubAgentic(server, { planRuns: () => [ordersRun, ...created] });
  return { starts, recover: () => (isDown = false) };
};

describe("RunMigrationPlanModal, the start", () => {
  it("starts one run per ticked application, once for a double click", async () => {
    const starts = serve();
    const { location, notifications } = renderDialog(inventory, {
      plan: planRef,
    });
    await waitFor(expectNextEnabled);
    await userEvent.clear(branchField());
    await userEvent.type(branchField(), "konveyor/quarkus");
    await toGivenApplications();
    await toSkills();
    await toReview();
    await waitFor(expectRunEnabled);
    expect(
      within(dialog()).getByText(
        "4 runs start right away, each in its own sandbox."
      )
    ).toBeInTheDocument();
    await userEvent.dblClick(runButton());
    await closed();

    expect(
      Object.fromEntries(
        starts.map(({ applicationId, targetBranch }) => [
          applicationId,
          targetBranch,
        ])
      )
    ).toEqual({
      1: "konveyor/quarkus",
      3: "konveyor/quarkus-claims-intake-3",
      4: "konveyor/quarkus-claims-adjuster-4",
      6: "konveyor/quarkus",
    });
    expect(starts).toHaveLength(4);
    starts.forEach(({ workflowRef }) => expect(workflowRef).toBe(plan.id));
    expectPlanRunsList(location());
    expect(notifications.pushNotification).toHaveBeenCalledWith({
      title: "4 runs of Java EE to Quarkus started",
      variant: "success",
    });
  });

  it("retries only the refused applications, with every choice locked", async () => {
    let isRefused = true;
    const starts = serve({
      migrations: ownViews,
      start: ({ applicationId }) =>
        isRefused && applicationId === 4
          ? quota()
          : { name: `run-${applicationId}` },
    });
    const { location } = renderDialog(inventory);
    await toApplications();
    await choosePlan("Claims Adjuster", liftPlan.name);
    // What did not start shows whatever the filters were.
    await toggleFilter("Archetype", "COBOL");
    await toSkills();
    await expandPlan(liftPlan.name);
    await userEvent.click(targetProfileField());
    await pickOption("Java 8");
    await userEvent.click(await includeBox(liftPlan.name));
    await runFromSkills();

    const alert = await within(dialog()).findByText(
      "1 application was not started"
    );
    expect(alert.closest("[tabindex='-1']")).toHaveFocus();
    expect(rowNames()).toEqual(["Claims Adjuster"]);
    expect(statusOf("Claims Adjuster")).toBe("Not started");
    expect(await reasonOf("Claims Adjuster")).toMatch(/exceeded quota/);
    expect(
      within(dialog()).queryByRole("button", { name: /^Migration plan for/ })
    ).toBeNull();
    expect(within(dialog()).queryByRole("textbox")).toBeNull();
    expect(
      within(dialog()).getByRole("button", { name: "View started runs" })
    ).toBeInTheDocument();
    await toSkills();
    expect(
      within(dialog()).getByRole("group", { name: "Target profile" })
    ).toHaveTextContent("Java 8");
    expect(await includeBox()).toBeDisabled();

    isRefused = false;
    await runFromSkills();
    await closed();
    expect(applicationsOf(starts)).toEqual([1, 4, 4]);
    const [refused, retried] = starts.filter(
      ({ applicationId }) => applicationId === 4
    );
    expect(retried).toEqual(refused);
    expect(retried).toMatchObject({
      workflowRef: liftPlan.id,
      targetProfile: { id: 32 },
      excludedSkills: ["jakarta"],
      startLabel: starts[0].startLabel,
    });
    expectPlanRunsList(location());
  });

  it("never starts a run again that exists although the Hub gave no answer", async () => {
    const { starts, recover } = serveUnanswered();
    renderDialog([billing, ledger], { plan: planRef });
    await toGivenApplications();
    await startRuns();

    await within(dialog()).findByText("1 application was not started");
    expect(statusOf("Billing")).toBe("Blocked");
    expect(await reasonOf("Billing")).toBe("Branch in use by lost-1");
    expect(checkboxOf("Billing")).toBeDisabled();
    // No run found: the row says to check first. (The start's own
    // translator gives the key in tests.)
    expect(statusOf("Ledger")).toBe("Not started");
    expect(await reasonOf("Ledger")).toMatch(/startOutcomeUnknown/);

    recover();
    await startRuns();
    await closed();
    expect(applicationsOf(starts)).toEqual([1, 6, 6]);
    expect(new Set(starts.map(({ startLabel }) => startLabel)).size).toBe(1);
  });

  it("says that all runs started when those without an answer are found", async () => {
    serveUnanswered();
    renderDialog([billing], { plan: planRef });
    await toGivenApplications();
    await startRuns();
    await within(dialog()).findByText("All runs started");
    expect(within(dialog()).queryByText(/not started/)).toBeNull();
    expectNextDisabled();
  });

  it("does not say that none will run after one plan for all was started", async () => {
    serveUnanswered();
    renderDialog(
      inventory.filter(({ name }) => ["Billing", "Archive"].includes(name))
    );
    await choosePlanForAll(plan.name);
    await startRuns();
    await within(dialog()).findByText("All runs started");
    expect(footerLines()).toEqual([]);
  });

  it("starts the others when an application was deleted", async () => {
    let starting = 6;
    const starts = serve({
      start: ({ applicationId }) =>
        applicationId === starting ? { name: `run-${applicationId}` } : quota(),
    });
    const { refetch } = renderDialog(inventory, { plan: planRef });
    await toGivenApplications();
    server.use(
      http.get(
        hub`/applications/1`,
        () => new HttpResponse(null, { status: 404 })
      ),
      http.get(hub`/applications`, () =>
        HttpResponse.json(inventory.filter(({ id }) => id !== 1))
      )
    );
    await startRuns();
    await within(dialog()).findByText("3 applications were not started");
    expect(applicationsOf(starts)).toEqual([3, 4, 6]);
    await refetch();
    expect(statusOf("Billing")).toBe("Not started");
    expect(await reasonOf("Billing")).toBe("message.applicationNotFound");
    expect(checkboxOf("Billing")).toBeDisabled();

    starting = 3;
    await startRuns();
    await within(dialog()).findByText("2 applications were not started");
    expect(applicationsOf(starts.slice(3))).toEqual([3, 4]);
    expect(rowNames()).toEqual(["Billing", "Claims Adjuster"]);
  });

  it("lists the refused applications first when nothing started", async () => {
    serve({ migrations: ownViews, start: quota });
    renderDialog(inventory);
    await toApplications();
    await choosePlan("Ledger", springPlan.name);
    await startRuns();
    await within(dialog()).findByText("2 applications were not started");
    expect(rowNames()).toEqual([
      "Billing",
      "Ledger",
      "Claims Adjuster",
      "Claims Intake",
      "Orders",
      "Archive",
    ]);
  });

  it("still lists an application that is left out of the retry", async () => {
    let refused = [1, 4, 6];
    serve({
      start: ({ applicationId }) =>
        refused.includes(applicationId)
          ? quota()
          : { name: `run-${applicationId}` },
    });
    renderDialog(inventory, { plan: planRef });
    await toGivenApplications();
    await startRuns();
    await within(dialog()).findByText("3 applications were not started");
    await userEvent.click(checkboxOf("Billing"));
    refused = [4];
    await startRuns();
    await within(dialog()).findByText("2 applications were not started");
    expect(rowNames()).toEqual(["Billing", "Claims Adjuster"]);
    expect(statusOf("Billing")).toBe("Not started");
    expect(checkboxOf("Billing")).not.toBeChecked();
  });

  it("goes back to the applications not started when the plan was deleted since", async () => {
    serve({
      start: ({ applicationId }) =>
        applicationId === ledger.id
          ? quota()
          : { name: `run-${applicationId}` },
    });
    const { refetch } = renderDialog([billing, ledger], { plan: planRef });
    await toGivenApplications();
    await startRuns();
    await within(dialog()).findByText("1 application was not started");
    await toSkills();
    stubAgentic(server, { plans: [] });
    await refetch();
    await within(dialog()).findByText("Java EE to Quarkus no longer exists");
    await userEvent.click(
      within(dialog()).getByRole("button", { name: "Back" })
    );
    expect(rowNames()).toEqual(["Ledger"]);
  });

  it("starts the others when a plan was deleted during Review", async () => {
    const starts = serve({ migrations: ownViews });
    const { location } = renderDialog(inventory);
    await toApplications();
    await choosePlan("Claims Adjuster", liftPlan.name);
    await toSkills();
    await toReview();
    stubAgentic(server, { plans: [plan, springPlan] });
    await userEvent.click(runButton());
    await within(dialog()).findByText("1 application was not started");
    expect(applicationsOf(starts)).toEqual([1]);
    expect(rowNames()).toEqual(["Claims Adjuster"]);
    expect(rowNamed("Claims Adjuster")).toHaveTextContent(liftPlan.name);
    expect(await reasonOf("Claims Adjuster")).toBe(
      "agentic.execution.startPlanGone"
    );
    expectNextDisabled();
    await userEvent.click(
      within(dialog()).getByRole("button", { name: "View started runs" })
    );
    await closed();
    expectPlanRunsList(location());
  });

  it("lets every choice change when nothing started", async () => {
    let isRefused = true;
    const starts = serve({
      migrations: ownViews,
      start: () => (isRefused ? quota() : { name: "run" }),
    });
    renderDialog([claimsIntake]);
    await selectPlan(plan.name);
    await toSkills();
    await userEvent.click(await includeBox());
    await runFromSkills();
    await within(dialog()).findByText("1 application was not started");
    expect(await reasonOf("Claims Intake")).toMatch(/exceeded quota/);
    expect(
      within(dialog()).queryByRole("button", { name: "View started runs" })
    ).toBeNull();
    // The refusal was of the plan before; the other plan leaves nothing out.
    await userEvent.click(
      within(dialog()).getByRole("button", { name: "Back" })
    );
    expect(branchField()).toBeEnabled();
    await selectPlan(liftPlan.name);
    await userEvent.click(nextButton());
    await waitForRows();
    expect(statusOf("Claims Intake")).toBeUndefined();
    await startRuns();
    await within(dialog()).findByText("1 application was not started");
    isRefused = false;
    await choosePlan("Claims Intake", plan.name);
    await startRuns();
    await closed();
    expect(
      starts.map(({ workflowRef, excludedSkills }) => [
        workflowRef,
        excludedSkills,
      ])
    ).toEqual([
      [plan.id, ["jakarta"]],
      [liftPlan.id, undefined],
      [plan.id, ["jakarta"]],
    ]);
    // Claims Adjuster, not selected, is on the same repository.
    expect(starts[0].targetBranch).toMatch(/-claims-intake-3$/);
  });
});
