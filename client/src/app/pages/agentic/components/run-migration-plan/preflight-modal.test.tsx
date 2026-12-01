jest.unmock("react-router-dom");

import { ComponentProps } from "react";
import userEvent from "@testing-library/user-event";
import { rest } from "msw";
import { MemoryRouter } from "react-router-dom";

import {
  ApplicationMigrationMap,
  ApplicationMigrationView,
  MigrationPlan,
} from "@app/agentic";
import { stubAgentic, stubAgenticError } from "@app/test-config/agentic-stubs";
import { withCapabilities } from "@app/test-config/capabilities";
import { render, screen, waitFor, within } from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import { MigrationPreflightModal } from "./preflight-modal";

/** A fresh default branch: `konveyor/migration-<seconds>`. */
const FRESH_BRANCH = expect.stringMatching(/^konveyor\/migration-\d+$/);

const view = (
  overrides: Partial<ApplicationMigrationView>
): ApplicationMigrationView => ({
  configured: true,
  intervention: "none",
  stages: [],
  preflight: "ready",
  plan: { id: "1", name: "Java EE to Quarkus" },
  ...overrides,
});

const applications = [
  { id: 1, name: "Customer Management" },
  { id: 2, name: "Branch Operations" },
  { id: 3, name: "Inventory Service" },
];

const migrations: ApplicationMigrationMap = {
  1: view({}),
  2: view({
    preflight: "blocked",
    preflightReason: "A source control credential reference is missing.",
  }),
  3: view({ preflight: "reviewRequired" }),
};

const plans: MigrationPlan[] = [
  { id: "1", name: "Java EE to Quarkus", description: "", stages: [] },
  { id: "2", name: "Spring Boot to Quarkus", description: "", stages: [] },
];

const renderModal = (
  props: Partial<ComponentProps<typeof MigrationPreflightModal>> = {},
  currentPath = "/"
) => {
  const onStartReady = jest.fn();
  render(
    <MemoryRouter initialEntries={[currentPath]}>
      <MigrationPreflightModal
        applications={applications}
        migrations={migrations}
        onClose={jest.fn()}
        onStartReady={onStartReady}
        {...props}
      />
    </MemoryRouter>
  );
  return { onStartReady };
};

const renderModalOnce = () =>
  render(
    <MemoryRouter>
      <MigrationPreflightModal
        applications={applications}
        migrations={migrations}
        onClose={jest.fn()}
        onStartReady={jest.fn()}
      />
    </MemoryRouter>
  );

const startButton = () =>
  screen.getByRole("button", { name: "agentic.execution.startReady" });
const targetBranch = () =>
  screen.getByRole("textbox", { name: /agentic\.execution\.targetBranch/ });

describe("MigrationPreflightModal", () => {
  beforeEach(() => {
    stubAgentic(server, { plans });
  });

  it("starts only the ready applications with the recommended Plan", async () => {
    const user = userEvent.setup();
    const { onStartReady } = renderModal();
    expect((targetBranch() as HTMLInputElement).value).toEqual(FRESH_BRANCH);
    expect(
      screen.getByText("A source control credential reference is missing.")
    ).toBeInTheDocument();
    await waitFor(() => expect(startButton()).toBeEnabled());
    await user.click(startButton());
    await waitFor(() =>
      expect(onStartReady).toHaveBeenCalledWith({
        applicationIds: [1],
        planSelection: "recommended",
        planId: undefined,
        targetBranch: FRESH_BRANCH,
      })
    );
  });

  it("requires a target branch and trims it", async () => {
    const user = userEvent.setup();
    const { onStartReady } = renderModal();
    await user.clear(targetBranch());
    await user.type(targetBranch(), "   ");
    await waitFor(() => expect(startButton()).toBeDisabled());
    expect(
      await screen.findByText("agentic.execution.targetBranchRequired")
    ).toBeInTheDocument();

    await user.clear(targetBranch());
    await user.type(targetBranch(), "  feature/x  ");
    await waitFor(() => expect(startButton()).toBeEnabled());
    await user.click(startButton());
    await waitFor(() =>
      expect(onStartReady).toHaveBeenCalledWith(
        expect.objectContaining({ targetBranch: "feature/x" })
      )
    );
  });

  it("requires a Plan when overriding the recommended Plan", async () => {
    const user = userEvent.setup();
    renderModal();
    await waitFor(() => expect(startButton()).toBeEnabled());
    await user.click(
      screen.getByRole("radio", { name: /agentic\.execution\.singlePlan/ })
    );
    await waitFor(() => expect(startButton()).toBeDisabled());
    await user.click(
      screen.getByRole("radio", { name: /agentic\.execution\.recommendedPlan/ })
    );
    await waitFor(() => expect(startButton()).toBeEnabled());
  });

  it("submits the override Plan when one is prefilled", async () => {
    const user = userEvent.setup();
    const { onStartReady } = renderModal({
      initialValues: { planSelection: "single", planId: "2" },
    });
    await waitFor(() => expect(startButton()).toBeEnabled());
    await user.click(startButton());
    await waitFor(() =>
      expect(onStartReady).toHaveBeenCalledWith({
        applicationIds: [1],
        planSelection: "single",
        planId: "2",
        targetBranch: FRESH_BRANCH,
      })
    );
  });

  it("is a dialog named by its title", () => {
    renderModal();
    expect(
      screen.getByRole("dialog", { name: "agentic.execution.startMigration" })
    ).toBeInTheDocument();
  });

  it("shows the readiness first, by name, with the ready count", () => {
    renderModal();
    const rows = screen.getAllByRole("row").slice(1);
    expect(rows.map((row) => row.textContent)).toEqual([
      expect.stringContaining("Branch Operations"),
      expect.stringContaining("Customer Management"),
      expect.stringContaining("Inventory Service"),
    ]);
    // 1 of 3: the caption adds that only ready applications start.
    expect(
      screen.getByText(/agentic\.execution\.readyCaption/)
    ).toHaveTextContent(
      "agentic.execution.readyCaption agentic.execution.readyOnly"
    );
  });

  it("shows Not selected for the plan until one plan for all is picked", async () => {
    const user = userEvent.setup();
    renderModal();
    expect(screen.getAllByText("Java EE to Quarkus")).toHaveLength(3);
    await user.click(
      screen.getByRole("radio", { name: /agentic\.execution\.singlePlan/ })
    );
    // Both the target profile and the plan depend on the plan picked.
    expect(screen.getAllByText("agentic.execution.notSelected")).toHaveLength(
      6
    );
    expect(screen.queryByText("Java EE to Quarkus")).not.toBeInTheDocument();
    expect(
      screen.getByText("agentic.execution.overrideCaution")
    ).toBeInTheDocument();
  });

  it("hides the override caution only while the rerun's own plan is picked", async () => {
    const user = userEvent.setup();
    renderModal({
      rerunPlan: { id: "1", name: "Java EE to Quarkus" },
      initialValues: { planSelection: "single", planId: "1" },
    });
    await screen.findAllByText("Java EE to Quarkus");
    expect(
      screen.queryByText("agentic.execution.overrideCaution")
    ).not.toBeInTheDocument();
    // Another plan is a real override.
    await user.click(
      screen.getByRole("button", { name: "agentic.execution.planOverride" })
    );
    await user.click(await screen.findByText("Spring Boot to Quarkus"));
    expect(
      await screen.findByText("agentic.execution.overrideCaution")
    ).toBeInTheDocument();
  });

  it("names applications, plans and blocking runs as plain text", () => {
    const run = { id: "1", name: "Run #1: Java EE to Quarkus" };
    renderModal({
      migrations: {
        ...migrations,
        2: view({
          preflight: "blocked",
          planRun: run,
          preflightReason: `${run.name} already migrated this application.`,
        }),
      },
    });
    // A link would close the dialog and lose its choices.
    expect(
      screen.getByText(`${run.name} already migrated this application.`)
    ).toBeInTheDocument();
    expect(screen.getByText("Branch Operations")).toBeInTheDocument();
    expect(
      within(screen.getByRole("dialog")).queryByRole("link")
    ).not.toBeInTheDocument();
  });

  it("offers only Close when no selected application is ready", () => {
    renderModal({ applications: applications.slice(1) });
    expect(
      screen.getByText("agentic.execution.noneReadyTitle")
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "agentic.execution.startReady" })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("radio", { name: /agentic\.execution\.singlePlan/ })
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "actions.close" })).toHaveClass(
      "pf-m-secondary"
    );
  });
});

describe("MigrationPreflightModal target branch", () => {
  const serveApplications = (branch: string) =>
    server.use(
      rest.get("/hub/applications", (_req, res, ctx) =>
        res(
          ctx.json(
            applications.map((application) => ({
              ...application,
              repository: {
                kind: "git",
                url: `https://git.example.com/${application.id}.git`,
                branch,
              },
            }))
          )
        )
      )
    );

  beforeEach(() => {
    stubAgentic(server, { plans });
  });

  it("starts on a fresh branch at every opening", () => {
    const now = jest.spyOn(Date, "now").mockReturnValue(1764400000000);
    try {
      const first = renderModalOnce();
      expect(targetBranch()).toHaveValue("konveyor/migration-1764400000");
      first.unmount();
      now.mockReturnValue(1764400060000);
      renderModalOnce();
      expect(targetBranch()).toHaveValue("konveyor/migration-1764400060");
    } finally {
      now.mockRestore();
    }
  });

  it("says a branch that is not a valid Git branch name, and Run waits", async () => {
    const user = userEvent.setup();
    renderModal();
    await waitFor(() => expect(startButton()).toBeEnabled());
    for (const invalid of ["feature..x", "feature:x", "/feature", "x.lock"]) {
      await user.clear(targetBranch());
      await user.type(targetBranch(), invalid);
      expect(
        await screen.findByText("agentic.execution.targetBranchInvalid")
      ).toBeInTheDocument();
      expect(targetBranch()).toHaveAttribute("aria-invalid", "true");
      expect(startButton()).toBeDisabled();
    }
    await user.clear(targetBranch());
    await user.type(targetBranch(), "feature/x");
    await waitFor(() => expect(startButton()).toBeEnabled());
    expect(
      screen.queryByText("agentic.execution.targetBranchInvalid")
    ).not.toBeInTheDocument();
    expect(
      screen.getByText("agentic.execution.targetBranchDescription")
    ).toBeInTheDocument();
  });

  it("says a branch that is the source branch of an application that runs", async () => {
    const user = userEvent.setup();
    serveApplications("main");
    renderModal();
    await waitFor(() => expect(startButton()).toBeEnabled());
    await user.clear(targetBranch());
    await user.type(targetBranch(), "main");
    expect(
      await screen.findByText("agentic.execution.targetBranchIsSource")
    ).toBeInTheDocument();
    expect(startButton()).toBeDisabled();
    await user.type(targetBranch(), "-migrated");
    await waitFor(() => expect(startButton()).toBeEnabled());
  });

  it("holds Run when two applications that run share a repository", async () => {
    server.use(
      rest.get("/hub/applications", (_req, res, ctx) =>
        res(
          ctx.json(
            applications.map((application) => ({
              ...application,
              repository: {
                kind: "git",
                url: "https://git.example.com/monorepo.git",
                path: `app-${application.id}`,
              },
            }))
          )
        )
      )
    );
    renderModal({ migrations: { 1: view({}), 3: view({}) } });
    expect(
      await screen.findByText("agentic.execution.targetBranchSharedRepository")
    ).toBeInTheDocument();
    expect(targetBranch()).toHaveAttribute("aria-invalid", "true");
    expect(startButton()).toBeDisabled();
  });

  it("waits for the applications' source branches before Run", async () => {
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    let isRequested = false;
    server.use(
      rest.get("/hub/applications", async (_req, res, ctx) => {
        isRequested = true;
        await held;
        return res(ctx.json(applications));
      })
    );
    renderModal();
    await waitFor(() => expect(isRequested).toBe(true));
    await screen.findAllByText("Java EE to Quarkus");
    // The rest of the dialog settles well within this; the records do not.
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(startButton()).toBeDisabled();
    release();
    await waitFor(() => expect(startButton()).toBeEnabled());
  });

  it("says the source branches could not be checked, and Run stays allowed", async () => {
    const user = userEvent.setup();
    server.use(
      rest.get("/hub/applications", (_req, res, ctx) => res(ctx.status(500)))
    );
    renderModal();
    expect(
      await screen.findByText("agentic.execution.targetBranchUnchecked")
    ).toBeInTheDocument();
    await waitFor(() => expect(startButton()).toBeEnabled());
    // Still checked as a Git branch name.
    await user.clear(targetBranch());
    await user.type(targetBranch(), "feature..x");
    expect(
      await screen.findByText("agentic.execution.targetBranchInvalid")
    ).toBeInTheDocument();
    expect(startButton()).toBeDisabled();
  });

  it("checks the source branch of the applications that run only", async () => {
    const user = userEvent.setup();
    // Only Customer Management is ready; the others' branches do not count.
    server.use(
      rest.get("/hub/applications", (_req, res, ctx) =>
        res(
          ctx.json([
            {
              id: 1,
              name: "Customer Management",
              repository: { branch: "main" },
            },
            { id: 2, name: "Branch Operations", repository: { branch: "dev" } },
          ])
        )
      )
    );
    renderModal();
    await waitFor(() => expect(startButton()).toBeEnabled());
    await user.clear(targetBranch());
    await user.type(targetBranch(), "dev");
    expect(startButton()).toBeEnabled();
    expect(
      screen.queryByText("agentic.execution.targetBranchIsSource")
    ).not.toBeInTheDocument();
  });
});

describe("MigrationPreflightModal without target profile plans", () => {
  beforeEach(() => {
    withCapabilities({ targetProfilePlans: false });
    stubAgentic(server, { plans });
  });

  it("asks for one plan for all, with no plan choice and no target profiles", async () => {
    const user = userEvent.setup();
    const { onStartReady } = renderModal({
      migrations: {
        1: view({ plan: undefined }),
        2: view({ plan: undefined }),
      },
      applications: applications.slice(0, 2),
    });
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
    expect(
      screen.getAllByRole("columnheader").map((header) => header.textContent)
    ).toEqual([
      "terms.application",
      "agentic.execution.planColumn",
      "agentic.execution.readiness",
    ]);
    await waitFor(() => expect(startButton()).toBeDisabled());
    await user.click(
      screen.getByRole("button", { name: "agentic.execution.planOverride" })
    );
    await user.click(await screen.findByText("Spring Boot to Quarkus"));
    // Not an override: target profiles have no plan to override.
    expect(
      screen.queryByText("agentic.execution.overrideCaution")
    ).not.toBeInTheDocument();
    await waitFor(() => expect(startButton()).toBeEnabled());
    await user.click(startButton());
    await waitFor(() =>
      expect(onStartReady).toHaveBeenCalledWith({
        applicationIds: [2, 1],
        planSelection: "single",
        planId: "2",
        targetBranch: FRESH_BRANCH,
      })
    );
  });
});

describe("MigrationPreflightModal alerts and empty states", () => {
  beforeEach(() => {
    stubAgentic(server, { plans });
  });

  it("titles its alerts as level 2 headings", () => {
    renderModal({ applications: applications.slice(1) });
    expect(
      screen.getByRole("heading", {
        level: 2,
        name: /agentic\.execution\.noneReadyTitle/,
      })
    ).toBeInTheDocument();
  });

  it("titles the unavailable alert as a level 2 heading", async () => {
    stubAgenticError(server, "applicationMigrations", 403);
    renderModal({ migrations: undefined });
    expect(
      await screen.findByRole("heading", {
        level: 2,
        name: /agentic\.execution\.unavailableTitle/,
      })
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "actions.close" })).toBeVisible();
  });

  it("refuses a plan whose stage Agent has no Model, and Run waits", async () => {
    // The stubbed Agents have no Model: the plans list reports plan 1 blocked.
    stubAgentic(server, {
      plans: [
        {
          ...plans[0],
          stages: [
            {
              id: "migrate",
              name: "Migrate",
              agent: { id: "a1", name: "Code Migrator" },
              instructions: "",
              requiresApproval: false,
              order: 1,
            },
          ],
        },
        plans[1],
      ],
    });
    renderModal();
    expect(
      await screen.findByRole("heading", {
        level: 2,
        name: /agentic\.execution\.cannotStartTitle/,
      })
    ).toBeInTheDocument();
    expect(
      screen.getByText("agentic.execution.planBlocked")
    ).toBeInTheDocument();
    // The row of the blocked plan does not read Ready, and says why.
    const row = screen.getByRole("row", { name: /Customer Management/ });
    expect(
      within(row).getByText("agentic.migrationStatus.preflightBlocked")
    ).toBeInTheDocument();
    expect(
      within(row).getByText("agentic.execution.preflightReason.noModel")
    ).toBeInTheDocument();
    expect(
      within(row).queryByText("agentic.migrationStatus.preflightReady")
    ).toBeNull();
    // The rest of the dialog settles well within this; the plan stays blocked.
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(startButton()).toBeDisabled();
  });

  it("says no application is selected, with only Close", () => {
    renderModal({ applications: [] });
    expect(
      screen.getByText("agentic.execution.noApplications")
    ).toBeInTheDocument();
    expect(screen.queryByRole("grid")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "agentic.execution.startReady" })
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "actions.close" })).toHaveClass(
      "pf-m-secondary"
    );
  });
});

describe("MigrationPreflightModal opened from a plan", () => {
  const plan = {
    id: "1",
    name: "Java EE to Quarkus",
    targetProfile: "Quarkus",
  };
  // Two ready rows (Account Ledger, Customer Management) and two that are not.
  const planApplications = [...applications, { id: 4, name: "Account Ledger" }];
  const planMigrations = { ...migrations, 4: view({}) };
  const renderFromPlan = (
    props: Partial<ComponentProps<typeof MigrationPreflightModal>> = {}
  ) =>
    renderModal({
      applications: planApplications,
      migrations: planMigrations,
      plan,
      ...props,
    });
  const rowOf = (name: string) =>
    screen.getByText(name).closest("tr") as HTMLElement;
  const checkboxOf = (name: string) =>
    within(rowOf(name)).getByRole("checkbox");
  // PF names the header checkbox itself; it cannot be renamed.
  const selectAll = () =>
    within(screen.getAllByRole("row")[0]).getByRole("checkbox");

  beforeEach(() => {
    stubAgentic(server, { plans });
  });

  it("names the plan and hides the plan choice and constant columns", () => {
    renderFromPlan();
    expect(
      screen.getByRole("grid", { name: "agentic.plan.applicationsOfPlan" })
    ).toBeInTheDocument();
    expect(
      screen.getByText("agentic.execution.preflightDescriptionPlanProfile")
    ).toBeInTheDocument();
    expect(
      screen.queryByText("agentic.execution.preflightDescription")
    ).not.toBeInTheDocument();
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "agentic.execution.planOverride" })
    ).not.toBeInTheDocument();
    expect(
      screen.getAllByRole("columnheader").map((header) => header.textContent)
    ).toEqual(["", "terms.application", "agentic.execution.readiness"]);
    // The plan is not repeated on every row.
    expect(screen.queryByText("Java EE to Quarkus")).not.toBeInTheDocument();
  });

  it("describes a plan of several target profiles by its name, and shows each row's profile", () => {
    renderFromPlan({
      plan: { id: "1", name: "Java EE to Quarkus" },
      migrations: {
        ...planMigrations,
        4: view({
          migrationPaths: [
            {
              archetype: { id: 1, name: "Java EE Application" },
              targetProfile: { id: 12, name: "OpenJDK 21 on OpenShift" },
              plan: { id: "1", name: "Java EE to Quarkus" },
            },
          ],
        }),
      },
    });
    expect(
      screen.getByText("agentic.execution.preflightDescriptionPlan")
    ).toBeInTheDocument();
    // The description names no target profile: the column says which one
    // each application runs on, as text (no pick is needed).
    expect(
      screen.getAllByRole("columnheader").map((header) => header.textContent)
    ).toEqual([
      "",
      "terms.application",
      "terms.targetProfile",
      "agentic.execution.readiness",
    ]);
    expect(rowOf("Account Ledger")).toHaveTextContent(
      "OpenJDK 21 on OpenShift"
    );
    expect(within(rowOf("Account Ledger")).queryByRole("button")).toBeNull();
  });

  it("starts with every ready application selected and the others disabled", async () => {
    const user = userEvent.setup();
    const { onStartReady } = renderFromPlan();
    expect(checkboxOf("Account Ledger")).toBeChecked();
    expect(checkboxOf("Customer Management")).toBeChecked();
    for (const name of ["Branch Operations", "Inventory Service"]) {
      expect(checkboxOf(name)).not.toBeChecked();
      expect(checkboxOf(name)).toBeDisabled();
    }
    // A blocked row keeps its reason.
    expect(
      screen.getByText("A source control credential reference is missing.")
    ).toBeInTheDocument();
    expect(
      screen.getByText("agentic.execution.selectedCaption")
    ).toBeInTheDocument();
    expect(selectAll()).toBeChecked();
    // The application names its row, and so its checkbox.
    expect(
      screen.getByRole("rowheader", { name: "Account Ledger" })
    ).toBeInTheDocument();

    await waitFor(() => expect(startButton()).toBeEnabled());
    await user.click(startButton());
    await waitFor(() =>
      expect(onStartReady).toHaveBeenCalledWith({
        applicationIds: [4, 1],
        planSelection: "single",
        planId: "1",
        targetBranch: FRESH_BRANCH,
      })
    );
  });

  it("runs only the selected applications and none at zero", async () => {
    const user = userEvent.setup();
    const { onStartReady } = renderFromPlan();
    await waitFor(() => expect(startButton()).toBeEnabled());

    await user.click(checkboxOf("Customer Management"));
    expect(checkboxOf("Customer Management")).not.toBeChecked();
    expect(selectAll()).not.toBeChecked();
    expect(selectAll()).toHaveProperty("indeterminate", true);
    await user.click(startButton());
    await waitFor(() =>
      expect(onStartReady).toHaveBeenCalledWith(
        expect.objectContaining({ applicationIds: [4], planId: "1" })
      )
    );

    await user.click(checkboxOf("Account Ledger"));
    expect(startButton()).toBeDisabled();

    // Select all picks the ready rows only.
    await user.click(selectAll());
    expect(checkboxOf("Account Ledger")).toBeChecked();
    expect(checkboxOf("Customer Management")).toBeChecked();
    expect(checkboxOf("Inventory Service")).not.toBeChecked();
    await waitFor(() => expect(startButton()).toBeEnabled());

    await user.click(selectAll());
    expect(checkboxOf("Account Ledger")).not.toBeChecked();
    expect(startButton()).toBeDisabled();
  });

  it("selects every ready row from the partial state", async () => {
    const user = userEvent.setup();
    renderFromPlan();
    // Its column header has a name of its own, not only its checkbox.
    expect(
      screen.getByRole("columnheader", { name: "actions.selectAll" })
    ).toContainElement(selectAll());
    await user.click(checkboxOf("Customer Management"));
    expect(selectAll()).toHaveProperty("indeterminate", true);
    await user.click(selectAll());
    expect(checkboxOf("Account Ledger")).toBeChecked();
    expect(checkboxOf("Customer Management")).toBeChecked();
    expect(selectAll()).toBeChecked();
  });

  it("selects the ready rows when readiness arrives after the dialog opens", async () => {
    const user = userEvent.setup();
    let releaseViews = () => {};
    const viewsReleased = new Promise<void>((resolve) => {
      releaseViews = resolve;
    });
    stubAgentic(server, {
      applicationMigrations: async () => {
        await viewsReleased;
        return planMigrations;
      },
    });
    const { onStartReady } = renderFromPlan({ migrations: undefined });
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    releaseViews();
    await waitFor(() => expect(selectAll()).toBeChecked());
    expect(checkboxOf("Account Ledger")).toBeChecked();
    expect(checkboxOf("Customer Management")).toBeChecked();
    expect(checkboxOf("Inventory Service")).not.toBeChecked();
    expect(
      screen.getByText("agentic.execution.selectedCaption")
    ).toBeInTheDocument();
    await waitFor(() => expect(startButton()).toBeEnabled());
    await user.click(startButton());
    await waitFor(() =>
      expect(onStartReady).toHaveBeenCalledWith(
        expect.objectContaining({ applicationIds: [4, 1], planId: "1" })
      )
    );
  });

  it("offers only Close when none of the plan's applications is ready", () => {
    renderFromPlan({ applications: applications.slice(1) });
    expect(
      screen.getByText("agentic.execution.noneReadyPlanTitle")
    ).toBeInTheDocument();
    expect(
      screen.getByText("agentic.execution.noneReadyPlanDescription")
    ).toBeInTheDocument();
    // Nothing to pick and nothing to count: no selection, no caption.
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.getByRole("grid").querySelector("caption")).toBeNull();
    // Each row still says why.
    expect(
      screen.getByText("A source control credential reference is missing.")
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "agentic.execution.startReady" })
    ).not.toBeInTheDocument();
  });
});
