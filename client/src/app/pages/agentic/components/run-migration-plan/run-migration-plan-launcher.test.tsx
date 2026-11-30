jest.unmock("react-router-dom");

import * as React from "react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import {
  Dropdown,
  DropdownItem,
  DropdownList,
  MenuToggle,
} from "@patternfly/react-core";

import {
  ApplicationMigrationView,
  MigrationPlan,
  PlanRun,
  PreflightFixedPlan,
} from "@app/agentic";
import { Ref } from "@app/api/models";
import {
  defaultReply,
  recordAgenticWrites,
  stubAgentic,
} from "@app/test-config/agentic-stubs";
import { withCapabilities } from "@app/test-config/capabilities";
import { createLocationProbe } from "@app/test-config/location-probe";
import { chooseFromMenu } from "@app/test-config/menu-keyboard";
import { render, screen, waitFor, within } from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import {
  rerunInitialValues,
  useRunMigrationPlanLauncher,
} from "./run-migration-plan-launcher";

const run = {
  id: "4",
  name: "Run #4: Java lift and shift",
  planId: "3",
  planName: "Java lift and shift",
  applications: [
    { id: 2, name: "Policy Administration" },
    { id: 4, name: "Order Service" },
  ],
  status: "Failed",
  targetBranch: "konveyor/lift-and-shift",
  startedAt: "2026-11-09T16:30:00Z",
  stageRuns: [],
} as PlanRun;

const view = (planId: string): ApplicationMigrationView => ({
  configured: true,
  plan: { id: planId, name: `Plan ${planId}` },
  intervention: "none",
  stages: [],
  preflight: "ready",
});

describe("rerunInitialValues", () => {
  it("keeps each application's own plan when it is the run's plan", () => {
    expect(
      rerunInitialValues(run, run.applications, { 2: view("3"), 4: view("3") })
    ).toEqual({ planSelection: "recommended", planId: "" });
  });

  it("uses the run's plan for all when an application now resolves elsewhere", () => {
    expect(
      rerunInitialValues(run, run.applications, { 2: view("3"), 4: view("1") })
    ).toEqual({ planSelection: "single", planId: "3" });
  });

  it("uses the run's plan for all when an application has no default plan", () => {
    // Several target profiles with a plan: no default, so "each
    // application's plan" would need a pick; the run's plan for all picks
    // the profile that uses it.
    const noDefault: ApplicationMigrationView = {
      ...view("3"),
      plan: undefined,
    };
    expect(
      rerunInitialValues(run, run.applications, { 2: view("3"), 4: noDefault })
    ).toEqual({ planSelection: "single", planId: "3" });
  });

  it("reads only the applications being launched", () => {
    // The application Migration tab launches its own application from a
    // run of several, holding only that application's view.
    const ownApplication = [run.applications[0]];
    expect(rerunInitialValues(run, ownApplication, { 2: view("3") })).toEqual({
      planSelection: "recommended",
      planId: "",
    });
    expect(
      rerunInitialValues(run, ownApplication, { 2: view("1") })
    ).toMatchObject({ planSelection: "single", planId: "3" });
  });

  it("uses the run's plan while the views are unknown", () => {
    expect(rerunInitialValues(run, run.applications, undefined)).toMatchObject({
      planSelection: "single",
      planId: "3",
    });
    expect(
      rerunInitialValues(run, run.applications, { 2: view("3") })
    ).toMatchObject({
      planSelection: "single",
    });
    expect(rerunInitialValues(run, [], {})).toMatchObject({
      planSelection: "single",
    });
  });
});

const mockCanRun = { value: true };
jest.mock("@app/auth", () => ({
  ...jest.requireActual("@app/auth"),
  useHasSomeScopes: () => mockCanRun.value,
}));

const plans: MigrationPlan[] = [
  { id: "1", name: "Java EE to Quarkus", description: "", stages: [] },
  { id: "3", name: "Java lift and shift", description: "", stages: [] },
];

/** A page with one trigger, as the launcher's callers render it. */
const Launcher: React.FC<
  Partial<Parameters<typeof useRunMigrationPlanLauncher>[0]> & {
    openWith?: Ref[];
    plan?: PreflightFixedPlan;
  }
> = ({ openWith, plan, ...options }) => {
  const { open, modal } = useRunMigrationPlanLauncher({
    linkCrumbs: [],
    ...options,
  });
  return (
    <>
      {open != null && (
        <button onClick={() => open(openWith, plan)}>Open</button>
      )}
      {modal}
    </>
  );
};

/**
 * A table row's kebab with the Run migration plan item. While the dialog is
 * open the row re-renders, as the inventory's rows do when it refetches, so
 * the toggle that opened the dialog is replaced by a new one.
 */
const MenuLauncher: React.FC = () => {
  const [isOpen, setIsOpen] = React.useState(false);
  const { open, modal } = useRunMigrationPlanLauncher({
    applications: [run.applications[0]],
    linkCrumbs: [],
  });
  const isDialogOpen = modal != null;
  const [rowRender, setRowRender] = React.useState(0);
  React.useEffect(() => {
    if (isDialogOpen) setRowRender((count) => count + 1);
  }, [isDialogOpen]);
  return (
    <>
      <div id="row-2" key={rowRender}>
        <Dropdown
          isOpen={isOpen}
          onOpenChange={setIsOpen}
          onSelect={() => setIsOpen(false)}
          shouldFocusToggleOnSelect
          toggle={(toggleRef) => (
            <MenuToggle
              ref={toggleRef}
              aria-label="Actions"
              variant="plain"
              isExpanded={isOpen}
              onClick={() => setIsOpen(!isOpen)}
            />
          )}
        >
          <DropdownList>
            <DropdownItem onClick={() => open?.(undefined)}>
              Run migration plan
            </DropdownItem>
          </DropdownList>
        </Dropdown>
      </div>
      {modal}
    </>
  );
};

const renderLauncher = (props: React.ComponentProps<typeof Launcher>) => {
  const probe = createLocationProbe();
  render(
    <MemoryRouter initialEntries={["/applications"]}>
      <Launcher {...props} />
      <probe.LocationProbe />
    </MemoryRouter>
  );
  return probe;
};

const dialog = () =>
  screen.findByRole("dialog", { name: "agentic.execution.startMigration" });
const rowNames = async () =>
  within(await dialog())
    .getAllByRole("row")
    .slice(1)
    .map((row) => within(row).getAllByRole("cell")[0]?.textContent);
const targetBranch = () =>
  screen.getByRole("textbox", { name: /agentic\.execution\.targetBranch/ });

describe("useRunMigrationPlanLauncher", () => {
  beforeEach(() => {
    mockCanRun.value = true;
    stubAgentic(server, {
      plans,
      applicationMigrations: { 2: view("3"), 4: view("3") },
    });
  });

  it("cannot be passed where a click handler goes", () => {
    // A click handler would hand `open` its event as the applications, and
    // the dialog would crash on it. tsc checks this line.
    type Open = NonNullable<
      ReturnType<typeof useRunMigrationPlanLauncher>["open"]
    >;
    const open: Open = jest.fn();
    // @ts-expect-error: `open` needs its applications (or `undefined`).
    const onClick: () => void = open;
    expect(onClick).toBe(open);
  });

  it("offers no launcher without the run write scope", () => {
    mockCanRun.value = false;
    renderLauncher({ applications: run.applications });
    expect(
      screen.queryByRole("button", { name: "Open" })
    ).not.toBeInTheDocument();
  });

  it("opens the dialog on the hook's applications", async () => {
    const user = userEvent.setup();
    renderLauncher({ applications: [run.applications[0]] });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Open" }));
    expect(await rowNames()).toEqual(["Policy Administration"]);
    // Each target profile's plan, and no caution: nothing is overridden.
    expect(
      screen.getByRole("radio", { name: /agentic\.execution\.recommendedPlan/ })
    ).toBeChecked();

    await user.click(screen.getByRole("button", { name: "actions.cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("opens the dialog on the applications given to open", async () => {
    const user = userEvent.setup();
    renderLauncher({
      applications: [run.applications[0]],
      openWith: [run.applications[1]],
    });
    await user.click(screen.getByRole("button", { name: "Open" }));
    expect(await rowNames()).toEqual(["Order Service"]);
  });

  it("runs exactly the plan given to open", async () => {
    const user = userEvent.setup();
    renderLauncher({
      openWith: run.applications,
      plan: { id: "3", name: "Java lift and shift" },
    });
    await user.click(screen.getByRole("button", { name: "Open" }));
    expect(
      within(await dialog()).getByText(
        "agentic.execution.preflightDescriptionPlan"
      )
    ).toBeInTheDocument();
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
    expect(
      screen.getByRole("grid", { name: "agentic.plan.applicationsOfPlan" })
    ).toBeInTheDocument();
  });

  it("reruns a failed run on its plan and a fresh branch", async () => {
    const user = userEvent.setup();
    // Order Service now resolves to another plan: the run's plan for all.
    stubAgentic(server, {
      plans,
      applicationMigrations: { 2: view("3"), 4: view("1") },
    });
    renderLauncher({ rerunOf: run });
    await user.click(screen.getByRole("button", { name: "Open" }));
    expect(await rowNames()).toEqual([
      "Order Service",
      "Policy Administration",
    ]);
    await waitFor(() =>
      expect(
        screen.getByRole("radio", { name: /agentic\.execution\.singlePlan/ })
      ).toBeChecked()
    );
    // Each row runs the run's plan.
    expect(
      within(await dialog()).getAllByText("Java lift and shift")
    ).toHaveLength(2);
    // Its own plan is not an override.
    expect(
      screen.queryByText("agentic.execution.overrideCaution")
    ).not.toBeInTheDocument();
    // A rerun never pushes to the failed run's branch again.
    expect((targetBranch() as HTMLInputElement).value).toMatch(
      /^konveyor\/migration-\d+$/
    );
  });

  it("keeps each application's plan when the run's plan is still theirs", async () => {
    const user = userEvent.setup();
    renderLauncher({ rerunOf: run });
    await user.click(screen.getByRole("button", { name: "Open" }));
    await dialog();
    await waitFor(() =>
      expect(
        screen.getByRole("radio", {
          name: /agentic\.execution\.recommendedPlan/,
        })
      ).toBeChecked()
    );
  });

  it("starts a rerun with the failed run's own exclusions, for its plan", async () => {
    const user = userEvent.setup();
    // Nothing to resolve them against: they are sent as kept.
    withCapabilities({ planSkillResolve: false });
    renderLauncher({
      rerunOf: {
        ...run,
        excludedSkills: [
          { id: "4", name: "Quarkus best practices" },
          { id: "6", name: "Corporate coding standards" },
        ],
      },
    });
    await user.click(screen.getByRole("button", { name: "Open" }));
    await dialog();
    expect(
      await screen.findByRole("button", {
        name: "agentic.runSkills.toggleExcluded",
      })
    ).toBeInTheDocument();
  });

  it("closes, tells the caller and opens the plan run once it starts", async () => {
    const user = userEvent.setup();
    // One plan for all: the start reads no migration paths.
    withCapabilities({ targetProfilePlans: false });
    const writes = recordAgenticWrites(server, "applicationMigrations", {
      start: defaultReply,
    });
    const onStarted = jest.fn();
    const probe = renderLauncher({
      openWith: [run.applications[0]],
      plan: { id: "3", name: "Java lift and shift" },
      onStarted,
    });
    await user.click(screen.getByRole("button", { name: "Open" }));
    await dialog();
    const runButton = screen.getByRole("button", {
      name: "agentic.execution.startReady",
    });
    await waitFor(() => expect(runButton).toBeEnabled());
    await user.click(runButton);

    await waitFor(() => expect(onStarted).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(writes.start).toEqual([
      expect.objectContaining({ applicationId: 2, workflowRef: "3" }),
    ]);
    expect(probe.location().pathname).toBe(
      `/plan-runs/${writes.start[0].planRunId}`
    );
  });

  it("returns focus to the row's new menu toggle when the dialog closes", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <MenuLauncher />
      </MemoryRouter>
    );
    const toggle = screen.getByRole("button", { name: "Actions" });
    await chooseFromMenu(user, toggle, "Run migration plan");
    expect(await rowNames()).toEqual(["Policy Administration"]);

    // The row re-rendered under the dialog: its toggle is a new element.
    expect(toggle).not.toBeInTheDocument();

    await user.keyboard("{Escape}");
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    );
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Actions" })).toHaveFocus()
    );
  });
});
