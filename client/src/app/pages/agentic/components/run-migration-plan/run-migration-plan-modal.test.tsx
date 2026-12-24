import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw/http";
import { MemoryRouter } from "react-router";

import { hub } from "@app/api/rest";
import {
  stubAgentic,
  stubAgenticPending,
} from "@app/test-config/agentic-stubs";
import { withCapabilities } from "@app/test-config/capabilities";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import { RunMigrationPlanModal } from "./run-migration-plan-modal";
import {
  branchField,
  branchValue,
  checkboxOf,
  dialog,
  expectNextDisabled,
  expectNextEnabled,
  includeBox,
  inventory,
  nextButton,
  openBulkMenu,
  openDialog,
  ownViews,
  plan,
  planMenu,
  planRef,
  quarkus,
  reasonOf,
  renderDialog,
  rowNamed,
  rowNames,
  selectAll,
  serve,
  statusOf,
  stepNames,
  table,
  toApplications,
  toGivenApplications,
  toReview,
  toSkills,
  toggleFilter,
} from "./run-migration-plan-modal.helpers";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);
jest.mock("react-router", () => jest.requireActual("react-router"));

const migrated = {
  planRun: { id: "done", name: "done" },
  planRunPlan: planRef,
  runPhase: "Succeeded" as const,
};
const toReviewFirst = {
  preflight: "reviewRequired" as const,
  preflightReason: "Confirm the migration target.",
};

describe("RunMigrationPlanModal, the applications", () => {
  it("lists what can start first, ticked, and says why the others cannot", async () => {
    serve();
    renderDialog(inventory, { plan: planRef });
    await toGivenApplications();
    await waitFor(() => expect(checkboxOf("Billing")).toBeChecked());
    expect(rowNames()).toEqual([
      "Billing",
      "Claims Adjuster",
      "Claims Intake",
      "Ledger",
      "Orders",
      "Archive",
    ]);
    expect(statusOf("Archive")).toBe("Blocked");
    expect(await reasonOf("Archive")).toBe("No source repository");
    expect(checkboxOf("Archive")).toBeDisabled();
    // A second run at once is the user's own decision.
    expect(statusOf("Orders")).toBe("Run in progress");
    expect(await reasonOf("Orders")).toBe(
      "java-ee-to-quarkus-x7k2p: Running. A new run starts another."
    );
    expect(checkboxOf("Orders")).not.toBeChecked();
    await userEvent.click(checkboxOf("Orders"));
    expect(checkboxOf("Orders")).toBeChecked();
  });

  it("says the server's block and review", async () => {
    serve({
      migrations: {
        1: { preflight: "blocked", preflightReason: "No verified model." },
        3: toReviewFirst,
        4: migrated,
      },
    });
    renderDialog(inventory, { plan: planRef });
    await toGivenApplications();
    await waitFor(() => expect(checkboxOf("Claims Adjuster")).toBeChecked());
    expect(statusOf("Claims Adjuster")).toBe("Migrated by this plan");
    expect(statusOf("Billing")).toBe("Blocked");
    expect(await reasonOf("Billing")).toBe("No verified model.");
    expect(checkboxOf("Billing")).toBeDisabled();
    expect(statusOf("Claims Intake")).toBe("Review before start");
    expect(await reasonOf("Claims Intake")).toBe(toReviewFirst.preflightReason);
    expect(checkboxOf("Claims Intake")).not.toBeChecked();
    expect(checkboxOf("Claims Intake")).toBeEnabled();
  });

  it("selects only what the filters show", async () => {
    serve();
    renderDialog(inventory, { plan: planRef });
    await toGivenApplications();
    await selectAll("Select none (0 items)");
    expectNextDisabled();
    expect(nextButton()).toHaveAccessibleDescription(
      "Select the applications to run."
    );

    await toggleFilter("Archetype", "Java EE");
    expect(rowNames()).toEqual(["Billing", "Claims Adjuster", "Claims Intake"]);
    await selectAll("Select all filtered (3 items)");
    expect(checkboxOf("Claims Intake")).toBeChecked();
    expect(within(dialog()).getByText("3 selected")).toBeInTheDocument();
  });

  it("says that an application on a shared repository pushes to its own branch", async () => {
    serve();
    renderDialog(inventory, { plan: planRef });
    await toGivenApplications();
    expect(
      within(rowNamed("Billing")).queryByText("Shared repository")
    ).toBeNull();
    await userEvent.click(
      within(rowNamed("Claims Intake")).getByText("Shared repository")
    );
    expect(
      await screen.findByRole("dialog", { name: "Shared repository" })
    ).toHaveTextContent(/followed by the application's name and ID/);
  });

  it("refuses a target branch that no run can push to, with why", async () => {
    serve();
    renderDialog(inventory, { plan: planRef });
    await waitFor(expectNextEnabled);
    const type = async (branch: string) => {
      await userEvent.clear(branchField());
      await userEvent.click(branchField());
      await userEvent.paste(branch);
    };
    await userEvent.clear(branchField());
    await waitFor(expectNextDisabled);
    expect(nextButton()).toHaveAccessibleDescription(
      expect.stringMatching(/^A target branch is required\./)
    );
    expect(
      within(dialog())
        .getByText(/^A target branch is required\./)
        .closest("[aria-live=polite]")
    ).not.toBeNull();
    // Git does not take it.
    await type("konveyor//mine");
    await within(dialog()).findByText(/^Enter a valid Git branch name\./);
    expectNextDisabled();
    // No room for the suffix of a shared repository.
    await type(`konveyor/${"b".repeat(182)}`);
    await within(dialog()).findByText(
      "This branch name is too long. Enter a shorter one."
    );
    expectNextDisabled();
    // The source branch of the ticked Billing and Ledger; the shared rows push
    // to their own.
    await type("main");
    await within(dialog()).findByText(
      "This is the source branch of 2 of the applications, Billing among them. Enter another branch."
    );
    expectNextDisabled();
    // The branch of Orders' run in progress.
    await type("konveyor/earlier");
    await toGivenApplications();
    expect(statusOf("Orders")).toBe("Blocked");
    expect(await reasonOf("Orders")).toBe(
      "Branch in use by java-ee-to-quarkus-x7k2p"
    );
    expect(statusOf("Billing")).toBeUndefined();
    // With no such application ticked it is their rows that say it.
    await selectAll("Select none (0 items)");
    await userEvent.click(
      within(dialog()).getByRole("button", { name: "Back" })
    );
    await type("main");
    await toGivenApplications();
    expect(statusOf("Billing")).toBe("Blocked");
    expect(await reasonOf("Billing")).toBe(
      "Source branch is the target branch"
    );
    expect(statusOf("Claims Intake")).toBeUndefined();
  });

  it("keeps what the user typed and ticked when the lists are read again", async () => {
    serve();
    const { refetch } = renderDialog(inventory, { plan: planRef });
    await waitFor(expectNextEnabled);
    await userEvent.type(branchField(), "-mine");
    const branch = branchValue();
    await toGivenApplications();
    await userEvent.click(checkboxOf("Billing"));
    await userEvent.click(checkboxOf("Orders"));
    await refetch();
    expect(checkboxOf("Billing")).not.toBeChecked();
    expect(checkboxOf("Orders")).toBeChecked();
    await userEvent.click(
      within(dialog()).getByRole("button", { name: "Back" })
    );
    expect(branchValue()).toBe(branch);
  });

  it("closes only the open menu on Escape, then the dialog", async () => {
    serve({ migrations: ownViews });
    renderDialog(inventory);
    await toApplications();
    await openBulkMenu();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    await userEvent.click(
      within(dialog()).getByRole("button", { name: "Archetype" })
    );
    await userEvent.click(screen.getByRole("checkbox", { name: "Java EE" }));
    await userEvent.click(screen.getByRole("checkbox", { name: "COBOL" }));
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    expect(
      within(dialog()).getByRole("button", { name: "Archetype 2" })
    ).toHaveFocus();
    await userEvent.click(planMenu("Claims Intake"));
    await screen.findByRole("option", { name: plan.name });
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
    expect(planMenu("Claims Intake")).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("moves focus to the step on Next and on Back", async () => {
    serve();
    renderDialog(inventory, { plan: planRef });
    await toGivenApplications();
    await toSkills();
    const include = await includeBox();
    await waitFor(() =>
      expect(document.activeElement).toContainElement(include)
    );
    await userEvent.click(
      within(dialog()).getByRole("button", { name: "Back" })
    );
    await waitFor(() =>
      expect(document.activeElement).toContainElement(table())
    );
  });

  it("stays open on Escape and Close during a start, and says how far it has got", async () => {
    serve();
    const onClose = jest.fn();
    const wizard = (progress?: { done: number; total: number }) => (
      <MemoryRouter>
        <RunMigrationPlanModal
          applications={inventory}
          plan={planRef}
          isStarting={progress != null}
          progress={progress}
          onClose={onClose}
          onStart={jest.fn()}
        />
      </MemoryRouter>
    );
    const { rerender } = render(wizard());
    await toGivenApplications();
    await toSkills();
    await toReview();
    rerender(wizard({ done: 2, total: 5 }));
    expect(
      within(dialog()).getByText("Starting runs: 2 of 5")
    ).toBeInTheDocument();
    expect(
      within(dialog()).getByRole("button", { name: "Back" })
    ).toBeDisabled();
    fireEvent.keyDown(dialog(), { key: "Escape" });
    await userEvent.click(
      within(dialog()).getByRole("button", { name: "Close" })
    );
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe("RunMigrationPlanModal, from a plan's page", () => {
  it("proposes the applications whose target profiles use the plan", async () => {
    serve({
      migrations: {
        ...ownViews,
        4: { ...ownViews[4], ...migrated },
        6: { migrationPaths: [quarkus], ...toReviewFirst },
      },
    });
    renderDialog(undefined, { plan: planRef });
    await waitFor(expectNextEnabled);
    expect(stepNames()).toEqual([
      "Migration plan",
      "Applications",
      "Skills",
      "Review",
    ]);
    expect(
      within(dialog()).getByRole("group", { name: "Migration plan" })
    ).toHaveTextContent(plan.name);
    expect(branchValue()).toMatch(/^konveyor\/java-ee-to-quarkus-\d{8}-\d{6}$/);
    await toGivenApplications();
    await waitFor(() => expect(checkboxOf("Billing")).toBeChecked());
    expect(rowNames()).toEqual([
      "Billing",
      "Claims Adjuster",
      "Claims Intake",
      "Ledger",
      "Orders",
    ]);
    expect(checkboxOf("Claims Intake")).toBeChecked();
    // One to review, one the plan migrated.
    expect(checkboxOf("Ledger")).not.toBeChecked();
    expect(checkboxOf("Claims Adjuster")).not.toBeChecked();
    await toggleFilter("Target profile", "Uses this plan");
    expect(rowNames()).toHaveLength(6);
  });

  it("opens empty when no target profile uses the plan, with a way to clear the filter", async () => {
    serve();
    renderDialog(undefined, { plan: planRef });
    await toGivenApplications();
    expect(within(table()).getByText("No results found")).toBeInTheDocument();
    await userEvent.click(
      within(table()).getByRole("button", { name: "Clear all filters" })
    );
    expect(rowNames()).toHaveLength(6);
    expect(
      within(dialog()).getByRole("button", { name: "Selection options" })
    ).toHaveFocus();
  });

  it("ticks nothing where the Hub serves no target profiles", async () => {
    withCapabilities({ targetProfilePlans: false });
    serve();
    renderDialog(undefined, { plan: planRef });
    await toGivenApplications();
    expect(statusOf("Billing")).toBeUndefined();
    expect(checkboxOf("Billing")).not.toBeChecked();
    expectNextDisabled();
  });

  it("shows nothing until the runs are read again", async () => {
    serve({ migrations: ownViews });
    const { queryClient } = renderDialog(undefined, { plan: planRef });
    await toGivenApplications();
    await userEvent.click(
      within(dialog()).getByRole("button", { name: "Cancel" })
    );
    const release = stubAgenticPending(server, "planRuns");
    openDialog();
    // Every other read has answered.
    await waitFor(() => expect(queryClient.isFetching()).toBe(1));
    expect(within(dialog()).queryByRole("textbox")).toBeNull();
    expectNextDisabled();
    release();
    await toGivenApplications();
    expect(checkboxOf("Billing")).toBeChecked();
  });

  it("says what the Hub answered when the applications could not be read, and goes on after Try again", async () => {
    serve();
    server.use(
      http.get(hub`/applications`, () =>
        HttpResponse.json({ message: "Hub down." }, { status: 503 })
      )
    );
    renderDialog(inventory, { plan: planRef });
    await within(dialog()).findByText("Hub down.");
    expectNextDisabled();
    server.use(
      http.get(hub`/applications`, () => HttpResponse.json(inventory))
    );
    await userEvent.click(
      within(dialog()).getByRole("button", { name: "Try again" })
    );
    await waitFor(expectNextEnabled);
  });

  it("says that the target profiles could not be loaded", async () => {
    serve({ migrations: { 1: { migrationPaths: undefined } } });
    renderDialog(inventory, { plan: planRef });
    await within(dialog()).findByText("Target profiles could not be loaded");
    await waitFor(expectNextEnabled);
  });

  it("starts nothing when the plan is gone, and says so", async () => {
    serve();
    stubAgentic(server, { plans: [] });
    renderDialog(inventory, { plan: planRef });
    await within(dialog()).findByText("Java EE to Quarkus no longer exists");
    expectNextDisabled();
    expect(nextButton()).toHaveAccessibleDescription(
      expect.stringContaining("Java EE to Quarkus no longer exists")
    );
  });
});
