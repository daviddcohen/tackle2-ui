import { waitFor, within } from "@app/test-config/test-utils";

import {
  dialog,
  expandPlan,
  includeBox,
  inventory,
  liftPlan,
  liftRef,
  ownViews,
  plan,
  planRef,
  reasonOf,
  renderDialog,
  rowNamed,
  runFromSkills,
  serve,
  servePlansUnlisted,
  statusOf,
  toSkills,
  waitForRows,
} from "./run-migration-plan-modal.helpers";
import { RunAgainRun } from "./run-row-plans";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);
jest.mock("react-router", () => jest.requireActual("react-router"));
jest.setTimeout(30000);

const profile11 = { id: 11, name: "Quarkus 3.x" };

describe("RunMigrationPlanModal, run again", () => {
  it("reruns each run on its plan and target profile, and blocks what can no longer run that way", async () => {
    const starts = serve({ migrations: ownViews });
    // No list shows the plans, and they still run.
    servePlansUnlisted();
    const applications = inventory.filter(({ id }) => id !== 2);
    renderDialog(applications, {
      rerun: new Map<number, RunAgainRun>([
        [1, { plan: planRef, targetProfile: profile11, excludedSkills: [] }],
        [
          3,
          {
            plan: liftRef,
            targetProfile: { id: 12, name: "OpenJDK 21" },
            excludedSkills: ["jakarta"],
          },
        ],
        // Its target profile uses another plan now.
        [4, { plan: liftRef, targetProfile: profile11, excludedSkills: [] }],
        // Its plan was deleted.
        [5, { plan: { id: "gone", name: "Gone plan" }, excludedSkills: [] }],
        // No target profile was recorded.
        [6, { plan: liftRef, excludedSkills: [] }],
      ]),
    });
    await waitForRows();
    await waitFor(() => expect(statusOf("Claims Adjuster")).toBe("Blocked"));
    expect(await reasonOf("Claims Adjuster")).toBe(
      "Quarkus 3.x no longer uses Java lift and shift"
    );
    expect(statusOf("Orders")).toBe("Blocked");
    expect(await reasonOf("Orders")).toBe("Gone plan no longer exists");
    // The plans are text: nothing to choose.
    expect(
      within(dialog()).queryByRole("button", { name: /^Migration plan for/ })
    ).toBeNull();
    expect(rowNamed("Claims Intake")).toHaveTextContent(liftPlan.name);
    expect(within(dialog()).getByText("3 selected")).toBeInTheDocument();

    await toSkills();
    await expandPlan(liftPlan.name);
    const include = await includeBox(liftPlan.name);
    expect(include).not.toBeChecked();
    expect(include).toBeDisabled();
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
      targetProfile: { id: 12 },
      archetype: { id: 1 },
      excludedSkills: ["jakarta"],
    });
    // What the step shows for a plan holds for each of its runs.
    expect(sent(6)).toMatchObject({
      workflowRef: liftPlan.id,
      excludedSkills: ["jakarta"],
    });
    expect(sent(6)).not.toHaveProperty("targetProfile");
  });
});
