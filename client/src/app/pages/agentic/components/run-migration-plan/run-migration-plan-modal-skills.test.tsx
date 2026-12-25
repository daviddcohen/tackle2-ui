import userEvent from "@testing-library/user-event";

import { agenticError, stubAgentic } from "@app/test-config/agentic-stubs";
import { screen, waitFor, within } from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import {
  billing,
  branchField,
  checkboxOf,
  choosePlan,
  claimsIntake,
  dialog,
  expandPlan,
  expectNextEnabled,
  expectRunEnabled,
  includeBox,
  inventory,
  ledger,
  liftPlan,
  ownViews,
  plan,
  planRef,
  planSkills,
  renderDialog,
  runFromSkills,
  serve,
  toApplications,
  toGivenApplications,
  toReview,
  toSkills,
} from "./run-migration-plan-modal.helpers";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);
jest.mock("react-router", () => jest.requireActual("react-router"));

const reviewRow = (planName: string) =>
  within(within(dialog()).getByRole("grid", { name: "Migration plans" }))
    .getByText(planName)
    .closest("tr") as HTMLElement;
/** What Review says of a plan: its name, applications and skills. */
const reviewCells = (planName: string) =>
  within(reviewRow(planName))
    .getAllByRole("cell")
    .slice(1)
    .map((cell) => cell.textContent);

describe("RunMigrationPlanModal, skills and review", () => {
  it("runs what was ticked, typed and cleared, also after Back and Next", async () => {
    const starts = serve();
    renderDialog([billing, ledger], { plan: planRef });
    await waitFor(expectNextEnabled);
    await userEvent.clear(branchField());
    await userEvent.type(branchField(), "konveyor/mine");
    await toGivenApplications();
    await userEvent.click(checkboxOf("Ledger"));
    await toSkills();
    await userEvent.click(await includeBox());
    await userEvent.click(
      within(dialog()).getByRole("button", { name: "Back" })
    );
    await toSkills();
    expect(await includeBox()).not.toBeChecked();
    await runFromSkills();
    await waitFor(() => expect(starts).toHaveLength(1));
    expect(starts[0]).toMatchObject({
      applicationId: billing.id,
      targetBranch: "konveyor/mine",
      excludedSkills: ["jakarta"],
    });
  });

  it("names on Review the skill excluded for these runs, until it is included again", async () => {
    serve();
    renderDialog([billing], { plan: planRef });
    await toGivenApplications();
    await toSkills();
    await userEvent.click(await includeBox());
    await toReview();
    expect(reviewCells(plan.name)).toEqual([plan.name, "1", "0 of 1"]);
    expect(
      within(dialog()).getByRole("list", { name: "Excluded skills" })
    ).toHaveTextContent("Jakarta EE namespace migration");
    await userEvent.click(
      within(dialog()).getByRole("button", { name: "Back" })
    );
    await userEvent.click(await includeBox());
    await toReview();
    expect(reviewCells(plan.name)).toEqual([plan.name, "1", "1"]);
    expect(within(dialog()).queryByText("Excluded skills")).toBeNull();
  });

  it("lists several plans closed, each with its number of skills", async () => {
    serve({ migrations: ownViews });
    renderDialog(inventory);
    await toApplications();
    await choosePlan("Ledger", liftPlan.name);
    await toSkills();
    for (const { name } of [plan, liftPlan]) {
      expect(
        await within(dialog()).findByRole("button", {
          name: `${name} 1 application, 1 skill`,
        })
      ).toHaveAttribute("aria-expanded", "false");
    }
    await expandPlan(plan.name);
    await userEvent.click(await includeBox(plan.name));
    expect(
      within(dialog()).getByRole("button", { name: /1 application, 0 skills$/ })
    ).toHaveTextContent(plan.name);
    // The same number as on Review.
    await toReview();
    expect(reviewCells(plan.name)).toEqual([plan.name, "1", "0 of 1"]);
  });

  it("says when the skills cannot be read, and lets the run go on", async () => {
    serve();
    stubAgentic(server, {
      planSkillsResolve: () => agenticError(400, "resolver down"),
    });
    renderDialog([billing], { plan: planRef });
    await toGivenApplications();
    await toSkills();
    await within(dialog()).findByText(/Skills could not be loaded/);
    await toReview();
    await waitFor(() =>
      expect(reviewCells(plan.name)).toEqual([plan.name, "1", "Unavailable"])
    );
    expectRunEnabled();

    await userEvent.click(
      within(dialog()).getByRole("button", { name: "Back" })
    );
    stubAgentic(server, { planSkillsResolve: () => planSkills });
    await userEvent.click(
      await within(dialog()).findByRole("button", { name: "Try again" })
    );
    expect(await includeBox()).toBeChecked();
  });

  it("says when the runs inherit no skill", async () => {
    serve();
    stubAgentic(server, {
      planSkillsResolve: () => ({
        stages: [{ ...planSkills.stages[0], skills: [] }],
        everyStage: [],
      }),
    });
    renderDialog([billing], { plan: planRef });
    await toGivenApplications();
    await toSkills();
    await within(dialog()).findByText("No skills inherited");
    expectNextEnabled();
  });

  it("says under the target branch when an application pushes to its own", async () => {
    serve();
    renderDialog([billing, claimsIntake], { plan: planRef });
    await toGivenApplications();
    await toSkills();
    await toReview();
    const ownBranches =
      "Applications that share a repository push to this branch followed by their name and ID.";
    expect(within(dialog()).getByText(ownBranches)).toBeInTheDocument();
    const back = () =>
      userEvent.click(within(dialog()).getByRole("button", { name: "Back" }));
    await back();
    await back();
    await userEvent.click(checkboxOf("Claims Intake"));
    await toSkills();
    await toReview();
    expect(within(dialog()).queryByText(ownBranches)).toBeNull();
  });

  it("sums up what runs before Run, and why the rest does not", async () => {
    serve({ migrations: ownViews });
    renderDialog(inventory);
    await toApplications();
    await choosePlan("Claims Adjuster", liftPlan.name);
    await toSkills();
    await toReview();
    await waitFor(() =>
      expect(reviewCells(liftPlan.name)).toEqual([liftPlan.name, "1", "1"])
    );
    expect(reviewCells(plan.name)).toEqual([plan.name, "1", "1"]);
    await userEvent.click(within(reviewRow(plan.name)).getByRole("button"));
    expect(
      within(dialog()).getByRole("list", { name: "Applications" })
    ).toHaveTextContent("Billing");

    const withoutPlan = "3 applications have no plan assigned";
    await userEvent.click(
      within(dialog()).getByRole("button", { name: withoutPlan })
    );
    expect(
      within(within(dialog()).getByRole("list", { name: withoutPlan }))
        .getAllByRole("listitem")
        .map(({ textContent }) => textContent)
    ).toEqual(["Claims Intake", "Ledger", "Orders"]);

    const cannotRun = "1 application will not run";
    await userEvent.click(
      within(dialog()).getByRole("button", { name: cannotRun })
    );
    expect(
      within(screen.getByRole("grid", { name: cannotRun }))
        .getAllByRole("row")
        .slice(1)
        .map(({ textContent }) => textContent)
    ).toEqual(["ArchiveNo source repository"]);
  });
});
