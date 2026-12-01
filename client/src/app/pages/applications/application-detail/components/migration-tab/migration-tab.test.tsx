jest.unmock("react-router-dom");

import userEvent from "@testing-library/user-event";
import { AxiosError, AxiosHeaders } from "axios";
import { MemoryRouter } from "react-router-dom";

import {
  ApplicationMigrationView,
  PlanRun,
  SkillsByStage,
  StageAgentRun,
} from "@app/agentic";
import { NotificationsContext } from "@app/components/NotificationsContext";
import { withCapabilities } from "@app/test-config/capabilities";
import {
  createMockNotifications,
  render,
  screen,
  waitFor,
  within,
} from "@app/test-config/test-utils";

import { DecoratedApplication } from "../../../useDecoratedApplications";

import { MigrationTab } from "./migration-tab";

const mockState: {
  migration?: ApplicationMigrationView;
  migrationsError?: unknown;
  migrationsLoading?: boolean;
  migrationsUpdatedAt?: number;
  planRun?: PlanRun;
  runError?: unknown;
  runLoading?: boolean;
  agentRuns?: StageAgentRun[];
  planRuns?: PlanRun[];
  planRunsLoading?: boolean;
  planRunsError?: unknown;
  planRunsQuery?: { planId?: string; applicationId?: number };
  canRun: boolean;
  open: jest.Mock;
  decide: jest.Mock;
  refetch: jest.Mock;
} = { canRun: true, open: jest.fn(), decide: jest.fn(), refetch: jest.fn() };

/** The API client's error for a Hub answer of `status` with `data`. */
const hubError = (status: number, data: unknown) =>
  new AxiosError(
    `Request failed with status code ${status}`,
    AxiosError.ERR_BAD_RESPONSE,
    undefined,
    undefined,
    {
      status,
      statusText: "",
      data,
      headers: {},
      config: { headers: new AxiosHeaders() },
    }
  );

jest.mock("@app/auth", () => ({
  ...jest.requireActual("@app/auth"),
  useHasSomeScopes: () => mockState.canRun,
}));

jest.mock("@app/queries/agentic", () => ({
  useFetchApplicationMigrations: () => ({
    migrations: mockState.migration ? { 1: mockState.migration } : {},
    isLoading: mockState.migrationsLoading ?? false,
    fetchError: mockState.migrationsError ?? null,
    refetch: mockState.refetch,
    lastUpdatedAt: mockState.migrationsUpdatedAt,
  }),
  useFetchPlanRun: () => ({
    planRun: mockState.planRun,
    isLoading: mockState.runLoading ?? false,
    fetchError: mockState.runError ?? null,
  }),
  useFetchPlanRunAgentRuns: () => ({ agentRuns: mockState.agentRuns ?? [] }),
  useFetchPlanRuns: (
    planId?: string,
    { applicationId }: { applicationId?: number } = {}
  ) => {
    mockState.planRunsQuery = { planId, applicationId };
    return {
      // Like the real hook: no runs until the list is read, and only the
      // runs that include the application asked for.
      planRuns: mockState.planRunsLoading
        ? []
        : (mockState.planRuns ?? []).filter(
            (run) =>
              applicationId == null ||
              run.applications.some((app) => app.id === applicationId)
          ),
      isLoading: mockState.planRunsLoading ?? false,
      fetchError: mockState.planRunsError ?? null,
    };
  },
  useResolveApplicationMigrationRequestMutation: () => ({
    mutateAsync: mockState.decide,
    isPending: false,
  }),
}));

// The launcher gives no `open` without the run write scope, like the real one.
jest.mock(
  "@app/pages/agentic/components/run-migration-plan/run-migration-plan-launcher",
  () => ({
    useRunMigrationPlanLauncher: () => ({
      open: mockState.canRun ? mockState.open : undefined,
      modal: null,
    }),
  })
);

const application = (archetypes: DecoratedApplication["archetypes"] = []) =>
  ({
    id: 1,
    name: "Customer Management",
    archetypes,
  }) as DecoratedApplication;

const skillsByStage: SkillsByStage = {
  stages: [
    {
      order: 1,
      name: "Prepare proposal",
      agent: { id: "a1", name: "Migration Proposal Agent" },
      skills: [
        {
          skill: { id: "7", name: "API compatibility checklist" },
          loadPolicy: "skill",
          from: [
            {
              kind: "agent",
              agent: { id: "a1", name: "Migration Proposal Agent" },
            },
          ],
          excluded: false,
        },
      ],
    },
  ],
  everyStage: [
    {
      application: { id: 1, name: "Customer Management" },
      skills: [
        {
          skill: { id: "5", name: "Corporate coding standards" },
          loadPolicy: "rule",
          from: [
            {
              kind: "application",
              application: { id: 1, name: "Customer Management" },
            },
          ],
          excluded: false,
        },
      ],
    },
  ],
};

const view = (
  overrides: Partial<ApplicationMigrationView> = {}
): ApplicationMigrationView => ({
  configured: true,
  intervention: "none",
  stages: [],
  preflight: "ready",
  plan: { id: "1", name: "Java EE to Quarkus" },
  targetProfile: { id: 11, name: "Quarkus 3.x" },
  archetype: { id: 4, name: "Java EE Application" },
  skills: skillsByStage,
  ...overrides,
});

const stageRun = (
  order: number,
  name: string,
  status: PlanRun["status"]
): PlanRun["stageRuns"][number] => ({
  stageId: `s${order}`,
  name,
  agent: { id: "a1", name: "Migration Proposal Agent" },
  instructions: "",
  requiresApproval: true,
  order,
  status,
});

const run = (
  status: PlanRun["status"],
  stageRuns: PlanRun["stageRuns"]
): PlanRun => ({
  id: "1",
  name: "Run #1: Java EE to Quarkus",
  planId: "1",
  planName: "Java EE to Quarkus",
  applications: [
    { id: 1, name: "Customer Management" },
    { id: 2, name: "Policy Administration" },
  ],
  status,
  targetBranch: "konveyor/agentic-migration",
  startedAt: "2026-11-10T10:06:00Z",
  stageRuns,
});

const runRef = { id: "1", name: "Run #1: Java EE to Quarkus" };

const renderTab = (
  app = application(),
  notifications = createMockNotifications(),
  initialEntry = "/applications/1?tab=migration"
) =>
  render(
    <NotificationsContext.Provider value={notifications}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <MigrationTab application={app} applicationId={1} linkCrumbs={[]} />
      </MemoryRouter>
    </NotificationsContext.Provider>
  );

const fact = (term: string, scope: HTMLElement = document.body) =>
  within(scope).getByText(term).closest(".pf-v6-c-description-list__group")
    ?.lastElementChild as HTMLElement;

const LATEST_RUN = "agentic.execution.latestPlanRun";
const latestRun = () => screen.getByRole("region", { name: LATEST_RUN });

describe("MigrationTab", () => {
  beforeEach(() => {
    mockState.migration = undefined;
    mockState.migrationsError = undefined;
    mockState.migrationsLoading = undefined;
    mockState.migrationsUpdatedAt = undefined;
    mockState.refetch = jest.fn();
    mockState.planRun = undefined;
    mockState.runError = undefined;
    mockState.runLoading = undefined;
    mockState.agentRuns = undefined;
    mockState.planRuns = undefined;
    mockState.planRunsLoading = undefined;
    mockState.planRunsError = undefined;
    mockState.canRun = true;
    mockState.open = jest.fn();
    mockState.decide = jest.fn().mockResolvedValue({});
  });

  describe("no migration plan", () => {
    const unconfigured = (overrides: Partial<ApplicationMigrationView> = {}) =>
      view({
        configured: false,
        plan: undefined,
        preflight: undefined,
        skills: undefined,
        ...overrides,
      });

    it("names a target profile without a plan and links to its archetype's profiles", () => {
      mockState.migration = unconfigured();
      renderTab(application([{ id: 4, name: "Java EE Application" }]));
      expect(
        screen.getByRole("heading", {
          name: "agentic.execution.noMigrationPathTitle",
        })
      ).toBeInTheDocument();
      expect(
        screen.getByText("agentic.execution.noPlanForProfileBody")
      ).toBeInTheDocument();
      expect(
        screen.getByRole("link", {
          name: "agentic.execution.viewTargetProfiles",
        })
      ).toHaveAttribute("href", "/archetypes/4/target-profiles");
      // The chain facts say which link is missing.
      expect(fact("agentic.entity.migrationPlan")).toHaveTextContent(
        "terms.notAssigned"
      );
      // No run: no Latest plan run section.
      expect(screen.queryByRole("region", { name: LATEST_RUN })).toBeNull();
    });

    it("says the archetype has no target profile", () => {
      mockState.migration = unconfigured({
        targetProfile: undefined,
        archetype: undefined,
      });
      renderTab(application([{ id: 3, name: "Node.js Service" }]));
      expect(
        screen.getByText("agentic.execution.noTargetProfileBody")
      ).toBeInTheDocument();
      expect(fact("terms.targetProfile")).toHaveTextContent("terms.none");
      expect(within(fact("terms.archetype")).getByRole("link")).toHaveAttribute(
        "href",
        "/archetypes?ar%3AactiveItem=3"
      );
      expect(
        screen.getByRole("link", {
          name: "agentic.execution.viewTargetProfiles",
        })
      ).toHaveAttribute("href", "/archetypes/3/target-profiles");
    });

    it("names the archetype's only target profile from the paths", () => {
      mockState.migration = unconfigured({
        targetProfile: undefined,
        archetype: undefined,
        migrationPaths: [
          {
            archetype: { id: 4, name: "Java EE Application" },
            targetProfile: { id: 11, name: "Quarkus 3.x" },
          },
        ],
      });
      renderTab(application([{ id: 4, name: "Java EE Application" }]));
      expect(
        screen.getByText("agentic.execution.noPlanForProfileBody")
      ).toBeInTheDocument();
      // The only path is the chain the facts show.
      expect(
        within(fact("terms.targetProfile")).getByRole("link", {
          name: "Quarkus 3.x",
        })
      ).toHaveAttribute(
        "href",
        "/archetypes/4/target-profiles#target-profile-11"
      );
    });

    it("says none of the archetype's target profiles has a plan", () => {
      mockState.migration = unconfigured({
        targetProfile: undefined,
        archetype: undefined,
        migrationPaths: [
          {
            archetype: { id: 4, name: "Java EE Application" },
            targetProfile: { id: 11, name: "Quarkus 3.x" },
          },
          {
            archetype: { id: 4, name: "Java EE Application" },
            targetProfile: { id: 12, name: "OpenJDK 21 on OpenShift" },
          },
        ],
      });
      renderTab(application([{ id: 4, name: "Java EE Application" }]));
      expect(
        screen.getByText("agentic.execution.noPlanForProfilesBody")
      ).toBeInTheDocument();
      expect(
        screen.queryByText("agentic.execution.noPlanForProfileBody")
      ).toBeNull();
      // Each path is listed; none can run, so no note about picking one.
      expect(
        within(fact("terms.targetProfiles")).getAllByRole("listitem")
      ).toHaveLength(2);
      expect(
        screen.queryByText("agentic.execution.migrationPathsNote")
      ).toBeNull();
      expect(
        screen.getByRole("link", {
          name: "agentic.execution.viewTargetProfiles",
        })
      ).toHaveAttribute("href", "/archetypes/4/target-profiles");
    });

    it("sends an application without an archetype to the archetypes", () => {
      renderTab(application([]));
      expect(
        screen.getByText("agentic.execution.noArchetypeBody")
      ).toBeInTheDocument();
      expect(fact("terms.archetype")).toHaveTextContent("terms.none");
      expect(
        screen.getByRole("link", { name: "agentic.execution.goToArchetypes" })
      ).toHaveAttribute("href", "/archetypes");
    });
  });

  it("shows the app placeholder while the migration loads", () => {
    mockState.migrationsLoading = true;
    renderTab();
    expect(screen.getByText("Loading...")).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", {
        name: "agentic.execution.noMigrationPathTitle",
      })
    ).not.toBeInTheDocument();
  });

  it("shows the app placeholder while the migration's run loads", () => {
    mockState.migration = view({ planRun: runRef, runPhase: "Running" });
    mockState.runLoading = true;
    renderTab();
    expect(screen.getByText("Loading...")).toBeInTheDocument();
    expect(screen.queryByText("terms.status")).not.toBeInTheDocument();
  });

  it("shows the Hub's answer and Try again when the migration cannot be read", async () => {
    mockState.migrationsError = hubError(403, {
      error: "Required scope not granted: agentic.workflowruns:get",
    });
    renderTab();
    expect(screen.getByText("agentic.fetchError.title")).toBeInTheDocument();
    expect(
      screen.getByText("Required scope not granted: agentic.workflowruns:get")
    ).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "agentic.fetchError.tryAgain" })
    );
    expect(mockState.refetch).toHaveBeenCalledTimes(1);
  });

  it("keeps the migration it read through a failed refresh, under an alert", async () => {
    mockState.migration = view({ planRun: runRef, runPhase: "Running" });
    mockState.migrationsUpdatedAt = Date.now();
    mockState.migrationsError = hubError(502, "");
    renderTab();
    expect(
      screen.getByRole("heading", { name: /agentic\.fetchError\.staleTitle/ })
    ).toBeInTheDocument();
    expect(
      screen.getByText("agentic.fetchError.unreachable")
    ).toBeInTheDocument();
    expect(screen.queryByText("message.unableToConnect")).toBeNull();
    // The facts read before stay.
    expect(screen.getByText("terms.status")).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "agentic.fetchError.tryAgain" })
    );
    expect(mockState.refetch).toHaveBeenCalledTimes(1);
  });

  describe("with a run", () => {
    const awaiting = () =>
      run("Running", [
        stageRun(1, "Prepare proposal", "AwaitingApproval"),
        stageRun(2, "Migrate", "Pending"),
      ]);

    it("leads with the decision, then the facts and the latest plan run", () => {
      mockState.migration = view({
        planRun: runRef,
        runPhase: "Running",
        intervention: "actionRequired",
        stages: [
          { stageName: "Prepare proposal", phase: "AwaitingApproval" },
          { stageName: "Migrate", phase: "Pending" },
        ],
      });
      mockState.planRun = awaiting();
      renderTab();

      // The alert's title is the tab's first heading, an h2 like the
      // section under it (the full list is checked below).
      expect(
        screen.getAllByRole("heading", { level: 2 })[0].textContent
      ).toContain("agentic.stageAttention.approvalTitle");
      expect(
        screen.getByRole("button", { name: "agentic.stageAttention.approve" })
      ).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: "agentic.stageAttention.reject" })
      ).toBeInTheDocument();
      // The chain: archetype, its target profile, the plan they resolve to.
      expect(
        within(fact("terms.archetype")).getByRole("link", {
          name: "Java EE Application",
        })
      ).toHaveAttribute("href", "/archetypes?ar%3AactiveItem=4");
      expect(
        within(fact("terms.targetProfile")).getByRole("link")
      ).toHaveAttribute(
        "href",
        "/archetypes/4/target-profiles#target-profile-11"
      );
      expect(
        within(fact("agentic.entity.migrationPlan")).getByRole("link")
      ).toHaveAttribute("href", "/migration-plans/1");
      // The run's facts and its stages are the Latest plan run section's.
      const section = latestRun();
      expect(
        within(fact("agentic.entity.planRun", section)).getByRole("link")
      ).toHaveAttribute("href", "/plan-runs/1");
      expect(fact("terms.targetBranch", section)).toHaveTextContent(
        "konveyor/agentic-migration"
      );
      expect(
        within(section).getByRole("grid", {
          name: "agentic.stageRunsTable.label",
        })
      ).toHaveTextContent("Prepare proposal");
      // No skills: the plan run page lists what each stage got.
      expect(
        screen.queryByText("agentic.applicationDetail.tabSkills")
      ).toBeNull();
      expect(screen.queryByText("agentic.stageSkills.title")).toBeNull();
      expect(
        screen
          .getAllByRole("heading", { level: 2 })
          .map((heading) => heading.textContent)
      ).toEqual([
        "Warning alert:agentic.stageAttention.approvalTitle",
        LATEST_RUN,
      ]);
    });

    it("without the run write scope waits for approval and offers no decision", () => {
      mockState.canRun = false;
      mockState.migration = view({
        planRun: runRef,
        runPhase: "Running",
        intervention: "actionRequired",
        stages: [{ stageName: "Prepare proposal", phase: "AwaitingApproval" }],
      });
      mockState.planRun = awaiting();
      renderTab();
      expect(
        screen.getByText("agentic.stageAttention.waitingBody")
      ).toBeInTheDocument();
      expect(
        screen.queryByRole("button", {
          name: "agentic.stageAttention.approve",
        })
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "agentic.stageAttention.reject" })
      ).not.toBeInTheDocument();
      expect(
        screen.getByRole("link", { name: "agentic.stageAttention.reviewStage" })
      ).toHaveAttribute("href", "/plan-runs/1/stages/s1?application=1");
    });

    // The decision moves only this application's own run: in a run on
    // several, the toast names the application.
    it.each([
      [
        "approve",
        "several",
        "agentic.stageAttention.approve",
        "agentic.planRun.stageApprovedForApplication",
      ],
      [
        "reject",
        "several",
        "agentic.stageAttention.reject",
        "agentic.execution.stageRejectedForApplication",
      ],
      [
        "approve",
        "one",
        "agentic.stageAttention.approve",
        "agentic.planRun.stageApproved",
      ],
      [
        "reject",
        "one",
        "agentic.stageAttention.reject",
        "agentic.execution.runRejected",
      ],
    ])(
      "confirms, then says what the %s decided in a run on %s",
      async (decision, applications, button, toast) => {
        mockState.migration = view({
          planRun: runRef,
          runPhase: "Running",
          intervention: "actionRequired",
        });
        mockState.planRun =
          applications === "one"
            ? { ...awaiting(), applications: [awaiting().applications[0]] }
            : awaiting();
        const notifications = createMockNotifications();
        renderTab(application(), notifications);
        screen.getByRole("button", { name: button }).click();
        const dialog = await screen.findByRole("dialog");
        within(dialog).getByRole("button", { name: button }).click();
        await waitFor(() =>
          expect(notifications.pushNotification).toHaveBeenCalledWith({
            title: toast,
            variant: "success",
          })
        );
        expect(mockState.decide).toHaveBeenCalledWith({
          applicationId: 1,
          decision,
        });
        // The decided alert's buttons go away: focus keeps the user's place.
        await waitFor(() =>
          expect(
            screen.getByRole("heading", { level: 2, name: LATEST_RUN })
          ).toHaveFocus()
        );
      }
    );

    it("offers no decision where the server keeps no stage approvals", () => {
      withCapabilities({ stageApproval: false });
      mockState.migration = view({
        planRun: runRef,
        runPhase: "Running",
        intervention: "actionRequired",
        stages: [{ stageName: "Prepare proposal", phase: "AwaitingApproval" }],
      });
      mockState.planRun = awaiting();
      renderTab();
      expect(
        screen.queryByRole("button", {
          name: "agentic.stageAttention.approve",
        })
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "agentic.stageAttention.reject" })
      ).not.toBeInTheDocument();
    });

    it("announces a new status: the Status fact is a polite live region", () => {
      mockState.migration = view({ planRun: runRef, runPhase: "Running" });
      mockState.planRun = run("Running", [
        stageRun(1, "Prepare proposal", "Running"),
      ]);
      const { rerender } = renderTab();
      const liveRegion = () =>
        fact("terms.status").querySelector("[aria-live]") as HTMLElement;
      const status = liveRegion();
      expect(status).toHaveAttribute("aria-live", "polite");
      expect(status).toHaveAttribute("aria-atomic", "true");
      expect(status).toHaveTextContent("agentic.runStatus.running");

      mockState.migration = view({ planRun: runRef, runPhase: "Succeeded" });
      rerender(
        <NotificationsContext.Provider value={createMockNotifications()}>
          <MemoryRouter initialEntries={["/applications/1?tab=migration"]}>
            <MigrationTab
              application={application()}
              applicationId={1}
              linkCrumbs={[]}
            />
          </MemoryRouter>
        </NotificationsContext.Provider>
      );
      // The same region, so the change is announced.
      expect(liveRegion()).toBe(status);
      expect(status).toHaveTextContent("agentic.runStatus.succeeded");
    });

    it("names the latest run's plan, and hides the target profile, without target profile plans", () => {
      withCapabilities({ targetProfilePlans: false });
      // The composed view: configured, no target profile, no plan of its own.
      mockState.migration = view({
        plan: undefined,
        targetProfile: undefined,
        archetype: undefined,
        planRun: runRef,
        planRunPlan: { id: "2", name: "Spring Boot upgrade" },
        runPhase: "Running",
      });
      mockState.planRun = run("Running", [
        stageRun(1, "Prepare proposal", "Running"),
      ]);
      renderTab(application([{ id: 4, name: "Java EE Application" }]));
      expect(screen.queryByText("terms.targetProfile")).toBeNull();
      expect(
        within(fact("agentic.entity.migrationPlan")).getByRole("link", {
          name: "Spring Boot upgrade",
        })
      ).toHaveAttribute("href", "/migration-plans/2");
    });

    it("hides the target profile and says Unavailable for the plan without target profile plans or a run plan", () => {
      withCapabilities({ targetProfilePlans: false });
      // The composed view: configured, no target profile, no plan.
      mockState.migration = view({
        plan: undefined,
        targetProfile: undefined,
        archetype: undefined,
        planRun: runRef,
        runPhase: "Running",
      });
      mockState.planRun = run("Running", [
        stageRun(1, "Prepare proposal", "Running"),
      ]);
      renderTab(application([{ id: 4, name: "Java EE Application" }]));
      expect(screen.queryByText("terms.targetProfile")).toBeNull();
      expect(fact("agentic.entity.migrationPlan")).toHaveTextContent(
        "agentic.common.unavailable"
      );
      expect(
        within(fact("terms.archetype")).getByRole("link", {
          name: "Java EE Application",
        })
      ).toBeInTheDocument();
    });

    it("keeps a profile without a known archetype as text", () => {
      mockState.migration = view({
        planRun: runRef,
        runPhase: "Running",
        archetype: undefined,
      });
      mockState.planRun = run("Running", []);
      renderTab();
      expect(fact("terms.targetProfile")).toHaveTextContent("Quarkus 3.x");
      expect(
        within(fact("terms.targetProfile")).queryByRole("link")
      ).not.toBeInTheDocument();
    });

    it("names every archetype, the target profile's first", () => {
      mockState.migration = view({ planRun: runRef, runPhase: "Running" });
      mockState.planRun = run("Running", []);
      renderTab(
        application([
          { id: 2, name: "Batch Jobs" },
          { id: 4, name: "Java EE Application" },
        ])
      );
      expect(
        within(fact("terms.archetypes"))
          .getAllByRole("link")
          .map((link) => link.textContent)
      ).toEqual(["Java EE Application", "Batch Jobs"]);
    });

    describe("several target profiles with a plan", () => {
      const javaEE = { id: 4, name: "Java EE Application" };
      const noDefault = (overrides: Partial<ApplicationMigrationView> = {}) =>
        view({
          plan: undefined,
          targetProfile: undefined,
          archetype: undefined,
          migrationPaths: [
            {
              archetype: javaEE,
              targetProfile: { id: 11, name: "Quarkus 3.x" },
              plan: { id: "1", name: "Java EE to Quarkus" },
            },
            {
              archetype: javaEE,
              targetProfile: { id: 12, name: "OpenJDK 21 on OpenShift" },
              plan: { id: "3", name: "Java lift and shift" },
            },
            {
              archetype: javaEE,
              targetProfile: { id: 13, name: "Payara 6" },
            },
          ],
          ...overrides,
        });

      it("lists each target profile with its plan in one fact, and says a run picks one", () => {
        mockState.migration = noDefault();
        renderTab(application([javaEE]));
        expect(
          within(fact("terms.targetProfiles")).getAllByRole("listitem")
        ).toHaveLength(3);
        expect(
          screen.getByText("agentic.execution.migrationPathsNote")
        ).toBeInTheDocument();
        // No single chain: no Target profile or Migration plan fact.
        expect(screen.queryByText("terms.targetProfile")).toBeNull();
        expect(screen.queryByText("agentic.entity.migrationPlan")).toBeNull();
      });

      it("says the latest run ran a plan none of its target profiles uses", () => {
        mockState.migration = noDefault({
          planRun: { id: "4", name: "Run #4: .NET lift and shift" },
          planRunPlan: { id: "7", name: ".NET lift and shift" },
          runPhase: "Failed",
        });
        mockState.planRun = run("Failed", []);
        renderTab(application([javaEE]));
        expect(
          screen.getByText("agentic.execution.latestRunUnusedPlan")
        ).toBeInTheDocument();
        expect(
          screen.queryByText("agentic.execution.latestRunOtherPlan")
        ).toBeNull();
      });

      it("says nothing when the latest run ran one of its target profiles' plans", () => {
        mockState.migration = noDefault({
          planRun: { id: "4", name: "Run #4: Java lift and shift" },
          planRunPlan: { id: "3", name: "Java lift and shift" },
          runPhase: "Failed",
        });
        mockState.planRun = run("Failed", []);
        renderTab(application([javaEE]));
        expect(
          screen.queryByText("agentic.execution.latestRunUnusedPlan")
        ).toBeNull();
        expect(
          screen.queryByText("agentic.execution.latestRunOtherPlan")
        ).toBeNull();
      });
    });

    it("says which plan the latest run ran when it is not the application's", () => {
      mockState.migration = view({
        planRun: { id: "4", name: "Run #4: Java lift and shift" },
        planRunPlan: { id: "3", name: "Java lift and shift" },
        runPhase: "Failed",
      });
      mockState.planRun = run("Failed", []);
      renderTab();
      expect(
        screen.getByText("agentic.execution.latestRunOtherPlan")
      ).toBeInTheDocument();
    });

    it("says nothing about the run's plan when it is the application's, or unknown", () => {
      mockState.migration = view({
        planRun: runRef,
        planRunPlan: { id: "1", name: "Java EE to Quarkus" },
        runPhase: "Running",
      });
      mockState.planRun = run("Running", []);
      const { unmount } = renderTab();
      expect(
        screen.queryByText("agentic.execution.latestRunOtherPlan")
      ).toBeNull();
      unmount();
      mockState.migration = view({ planRun: runRef, runPhase: "Running" });
      renderTab();
      expect(
        screen.queryByText("agentic.execution.latestRunOtherPlan")
      ).toBeNull();
    });

    it("names the target profile this application ran on in its latest run, linked", () => {
      mockState.migration = view({ planRun: runRef, runPhase: "Running" });
      mockState.planRun = {
        ...run("Running", []),
        targetProfiles: [
          {
            application: { id: 1, name: "Customer Management" },
            targetProfile: { id: 12, name: "OpenJDK 21 on OpenShift" },
            archetype: { id: 4, name: "Java EE Application" },
          },
          {
            application: { id: 2, name: "Policy Administration" },
            targetProfile: { id: 11, name: "Quarkus 3.x" },
            archetype: { id: 4, name: "Java EE Application" },
          },
        ],
      };
      renderTab();
      const ranOn = fact("terms.targetProfile", latestRun());
      expect(ranOn).toHaveTextContent("OpenJDK 21 on OpenShift");
      expect(
        within(ranOn).getByRole("link", { name: "OpenJDK 21 on OpenShift" })
      ).toHaveAttribute(
        "href",
        "/archetypes/4/target-profiles#target-profile-12"
      );
    });

    it("says None when the latest run used no target profile, and a profile without an archetype as text", () => {
      mockState.migration = view({ planRun: runRef, runPhase: "Running" });
      mockState.planRun = {
        ...run("Running", []),
        targetProfiles: [
          {
            application: { id: 1, name: "Customer Management" },
            targetProfile: null,
          },
        ],
      };
      const { unmount } = renderTab();
      expect(fact("terms.targetProfile", latestRun())).toHaveTextContent(
        "terms.none"
      );
      unmount();
      mockState.planRun = {
        ...run("Running", []),
        targetProfiles: [
          {
            application: { id: 1, name: "Customer Management" },
            targetProfile: { id: 12, name: "OpenJDK 21 on OpenShift" },
          },
        ],
      };
      renderTab();
      const ranOn = fact("terms.targetProfile", latestRun());
      expect(ranOn).toHaveTextContent("OpenJDK 21 on OpenShift");
      expect(within(ranOn).queryByRole("link")).toBeNull();
    });

    it("adds no run target profile fact when the run does not report this application's", () => {
      mockState.migration = view({ planRun: runRef, runPhase: "Running" });
      mockState.planRun = run("Running", []);
      const { unmount } = renderTab();
      expect(within(latestRun()).queryByText("terms.targetProfile")).toBeNull();
      unmount();
      mockState.planRun = {
        ...run("Running", []),
        targetProfiles: [
          {
            application: { id: 2, name: "Policy Administration" },
            targetProfile: { id: 11, name: "Quarkus 3.x" },
            archetype: { id: 4, name: "Java EE Application" },
          },
        ],
      };
      renderTab();
      expect(within(latestRun()).queryByText("terms.targetProfile")).toBeNull();
    });

    it("says Not run for the stages an ended run never started", () => {
      mockState.migration = view({
        planRun: runRef,
        runPhase: "Failed",
        stages: [
          { stageName: "Prepare proposal", phase: "Failed" },
          { stageName: "Migrate", phase: "Pending" },
        ],
      });
      mockState.planRun = run("Failed", [
        stageRun(1, "Prepare proposal", "Failed"),
        stageRun(2, "Migrate", "Pending"),
      ]);
      renderTab();
      const rows = within(
        screen.getByRole("grid", { name: "agentic.stageRunsTable.label" })
      ).getAllByRole("row");
      expect(rows[2]).toHaveTextContent("agentic.runStatus.notRun");
      expect(rows[2]).not.toHaveTextContent("agentic.runStatus.pending");
    });

    it("says Not run once this application's run ended, while another application's goes on", () => {
      mockState.migration = view({
        planRun: runRef,
        runPhase: "Failed",
        stages: [
          { stageName: "Prepare proposal", phase: "Failed" },
          { stageName: "Migrate", phase: "Pending" },
        ],
      });
      // Policy Administration still runs stage 2: the run has not ended.
      mockState.planRun = run("Running", [
        stageRun(1, "Prepare proposal", "Failed"),
        stageRun(2, "Migrate", "Running"),
      ]);
      renderTab();
      const rows = within(
        screen.getByRole("grid", { name: "agentic.stageRunsTable.label" })
      ).getAllByRole("row");
      expect(rows[2]).toHaveTextContent("agentic.runStatus.notRun");
      expect(rows[2]).not.toHaveTextContent("agentic.runStatus.pending");
    });

    it("reads this application's failure reason and stage ends from the run's agent runs", () => {
      // The Hub's view has each stage's phase only: no reason, no end.
      mockState.migration = view({
        planRun: runRef,
        runPhase: "Failed",
        stages: [
          { stageName: "Prepare proposal", phase: "Succeeded" },
          { stageName: "Migrate", phase: "Failed" },
        ],
      });
      mockState.planRun = run("Failed", [
        stageRun(1, "Prepare proposal", "Succeeded"),
        stageRun(2, "Migrate", "Failed"),
      ]);
      const agentRun = (
        stageId: string,
        applicationId: number,
        overrides: Partial<StageAgentRun>
      ): StageAgentRun => ({
        name: `run-1-${stageId}-${applicationId}`,
        runId: "1",
        stageId,
        application: { id: applicationId, name: `App ${applicationId}` },
        phase: "Succeeded",
        containers: [],
        ...overrides,
      });
      mockState.agentRuns = [
        agentRun("s1", 1, { completedAt: "2026-11-10T10:20:00Z" }),
        agentRun("s2", 2, {
          phase: "Failed",
          failureReason: "Policy Administration did not build.",
        }),
        agentRun("s2", 1, {
          phase: "Failed",
          completedAt: "2026-11-10T10:45:00Z",
          failureReason: "The agent hit its turn limit.",
        }),
      ];
      renderTab();
      expect(
        screen.getByText("The agent hit its turn limit.")
      ).toBeInTheDocument();
      expect(
        screen.queryByText("Policy Administration did not build.")
      ).toBeNull();
      const stages = within(
        screen.getByRole("grid", { name: "agentic.stageRunsTable.label" })
      ).getAllByRole("row");
      expect(stages[1]).toHaveTextContent("2026-11-10 10:20");
      expect(stages[2]).toHaveTextContent("2026-11-10 10:45");
      expect(stages[2]).not.toHaveTextContent("The agent hit its turn limit.");
    });

    it.each([
      [
        "with its agent run's reason",
        { waitingReason: "Waiting for sandbox pod" },
        "agentic.stageRun.agentStartingReason",
      ],
      ["without a reason", {}, "agentic.stageRun.agentStarting"],
    ] as const)(
      "marks the stage this application's run is starting as starting, %s",
      (_, own, key) => {
        // The view names the starting stage as current, like the inventory.
        mockState.migration = view({
          planRun: runRef,
          runPhase: "Running",
          currentStage: "Migrate",
          stages: [
            { stageName: "Prepare proposal", phase: "Succeeded" },
            { stageName: "Migrate", phase: "Pending" },
            { stageName: "Verify", phase: "Pending" },
          ],
        });
        mockState.planRun = run("Running", [
          stageRun(1, "Prepare proposal", "Succeeded"),
          { ...stageRun(2, "Migrate", "Pending"), starting: true },
          stageRun(3, "Verify", "Pending"),
        ]);
        const agentRun = (
          applicationId: number,
          overrides: Partial<StageAgentRun>
        ): StageAgentRun => ({
          name: `run-1-s2-${applicationId}`,
          runId: "1",
          stageId: "s2",
          application: { id: applicationId, name: `App ${applicationId}` },
          phase: "Pending",
          containers: [],
          ...overrides,
        });
        // Another application's reason is not this one's.
        mockState.agentRuns = [
          agentRun(2, { waitingReason: "Policy Administration waits" }),
          agentRun(1, own),
        ];
        renderTab();
        const rows = within(
          screen.getByRole("grid", { name: "agentic.stageRunsTable.label" })
        ).getAllByRole("row");
        expect(rows[2]).toHaveTextContent(key);
        expect(rows[2]).toHaveTextContent("agentic.runStatus.pending");
        // A stage the run has not reached does not read as starting.
        expect(rows[3]).not.toHaveTextContent("agentic.stageRun.agentStarting");
        expect(rows[1]).not.toHaveTextContent("agentic.stageRun.agentStarting");
      }
    );

    it("says no stage is starting once this application's run has ended", () => {
      mockState.migration = view({
        planRun: runRef,
        runPhase: "Failed",
        currentStage: "Migrate",
        stages: [
          { stageName: "Prepare proposal", phase: "Succeeded" },
          { stageName: "Migrate", phase: "Pending" },
        ],
      });
      mockState.planRun = run("Failed", [
        stageRun(1, "Prepare proposal", "Succeeded"),
        stageRun(2, "Migrate", "Pending"),
      ]);
      renderTab();
      expect(screen.queryByText(/agentic\.stageRun\.agentStarting/)).toBeNull();
    });

    it("shows no other application's failure while this application's run goes on", () => {
      mockState.migration = view({
        planRun: runRef,
        runPhase: "Running",
        stages: [
          { stageName: "Prepare proposal", phase: "Succeeded" },
          { stageName: "Migrate", phase: "Running" },
        ],
      });
      // Policy Administration failed Prepare proposal; this application
      // goes on to Migrate.
      mockState.planRun = run("Running", [
        {
          ...stageRun(1, "Prepare proposal", "Failed"),
          output: "Policy Administration did not build.",
          applicationStatuses: [
            { applicationId: 1, status: "Succeeded", runEnded: false },
            { applicationId: 2, status: "Failed", runEnded: true },
          ],
        },
        {
          ...stageRun(2, "Migrate", "Running"),
          applicationStatuses: [
            { applicationId: 1, status: "Running", runEnded: false },
            { applicationId: 2, status: "Pending", runEnded: true },
          ],
        },
      ]);
      renderTab();
      expect(
        screen.queryByText(
          /agentic\.stageAttention\.(failedTitle|runFailedTitle)/
        )
      ).toBeNull();
      expect(
        screen.queryByText("Policy Administration did not build.")
      ).toBeNull();
      expect(
        screen.queryByRole("button", {
          name: "agentic.stageAttention.runMigrationPlan",
        })
      ).toBeNull();
    });

    it("says why this application's run failed when no stage does, with no repository advice", () => {
      mockState.migration = view({
        planRun: runRef,
        runPhase: "Failed",
        failureReason: 'AgentWorkflow "java-ee-to-quarkus" not found',
        stages: [
          { stageName: "Prepare proposal", phase: "Failed" },
          { stageName: "Migrate", phase: "Pending" },
        ],
      });
      mockState.planRun = run("Failed", [
        {
          ...stageRun(1, "Prepare proposal", "Failed"),
          output: "Policy Administration did not build.",
        },
        stageRun(2, "Migrate", "Pending"),
      ]);
      renderTab();
      expect(
        screen.getByText('AgentWorkflow "java-ee-to-quarkus" not found')
      ).toBeInTheDocument();
      expect(
        screen.queryByText("Policy Administration did not build.")
      ).toBeNull();
      expect(
        screen.queryByText("agentic.stageAttention.failedNextStep")
      ).toBeNull();
    });

    it.each([
      [
        { runPhase: "Pending", waitingReason: "Plan not Ready" },
        "waitingToStartReason",
      ],
      [{ runPhase: "Running", heldReason: "Plan not Ready" }, "heldReason"],
    ] as const)(
      "says in its Status why the run waits to start or is held: %j",
      (overrides, key) => {
        mockState.migration = view({ planRun: runRef, ...overrides });
        mockState.planRun = run(overrides.runPhase, [
          stageRun(1, "Prepare proposal", "Pending"),
        ]);
        renderTab();
        expect(fact("terms.status")).toHaveTextContent(`agentic.common.${key}`);
      }
    );

    it("words a decision for this application, which moves only its own run", () => {
      mockState.migration = view({
        planRun: runRef,
        runPhase: "Running",
        intervention: "actionRequired",
        stages: [
          { stageName: "Prepare proposal", phase: "AwaitingApproval" },
          { stageName: "Migrate", phase: "Pending" },
        ],
      });
      mockState.planRun = awaiting();
      renderTab();
      expect(
        screen.getByText("agentic.stageAttention.decisionBodyApplication")
      ).toBeInTheDocument();
      expect(
        screen.queryByText("agentic.stageAttention.decisionBody")
      ).toBeNull();
    });

    it("sends the user to the run when it cannot be read and needs action", () => {
      mockState.migration = view({
        planRun: runRef,
        runPhase: "Failed",
      });
      mockState.runError = new Error("503");
      renderTab();
      expect(
        screen.getByRole("heading", {
          level: 2,
          name: /agentic\.execution\.planRunUnavailable/,
        })
      ).toBeInTheDocument();
      expect(
        screen.getByRole("link", { name: "agentic.execution.viewPlanRun" })
      ).toHaveAttribute("href", "/plan-runs/1");
      expect(fact("terms.targetBranch")).toHaveTextContent(
        "agentic.common.unavailable"
      );
    });

    it("says Unavailable for the branch when the run never arrives", () => {
      // A run id the query will not fetch: no error, no run, no loading.
      mockState.migration = view({ planRun: runRef, runPhase: "Running" });
      renderTab();
      expect(fact("terms.targetBranch")).toHaveTextContent(
        "agentic.common.unavailable"
      );
    });

    it("lists the commits of a finished migration, the branch once", () => {
      mockState.migration = view({
        planRun: runRef,
        runPhase: "Succeeded",
        result: {
          repositoryName: "customer-management",
          targetBranch: "konveyor/agentic-migration",
          branchUrl: "https://git.example.com/tree/konveyor",
          commits: [
            {
              hash: "007a69cafe",
              message: "Prepare proposal: apply migration changes",
              stageName: "Prepare proposal",
              url: "https://git.example.com/commit/007a69cafe",
            },
          ],
        },
      });
      mockState.planRun = run("Succeeded", [
        stageRun(1, "Prepare proposal", "Succeeded"),
      ]);
      renderTab();
      expect(
        within(fact("terms.targetBranch")).getByRole("link")
      ).toHaveAttribute("href", "https://git.example.com/tree/konveyor");
      expect(
        screen.getByRole("heading", { name: "agentic.execution.commitsTitle" })
      ).toBeInTheDocument();
      const commitLink = screen.getByRole("link", { name: "007a69cafe" });
      expect(commitLink).toHaveAttribute(
        "href",
        "https://git.example.com/commit/007a69cafe"
      );
      expect(commitLink).toHaveAttribute("target", "_blank");
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });
  });

  describe("latest plan run", () => {
    const succeeded = () => {
      mockState.migration = view({ planRun: runRef, runPhase: "Succeeded" });
      mockState.planRun = run("Succeeded", [
        stageRun(1, "Prepare proposal", "Succeeded"),
      ]);
    };
    const otherRun = { ...run("Succeeded", []), id: "2", name: "Run #2" };

    it("holds the run's facts, the top facts only the application's", () => {
      succeeded();
      renderTab();
      const section = latestRun();
      expect(fact("terms.started", section)).toHaveTextContent(
        "2026-11-10 10:06"
      );
      // The top facts: the application's migration, not its run.
      const top = screen.getByText("terms.status").closest("dl") as HTMLElement;
      expect(within(top).queryByText("agentic.entity.planRun")).toBeNull();
      expect(within(top).queryByText("terms.targetBranch")).toBeNull();
      expect(
        within(section).queryByText("agentic.stageSkills.title")
      ).toBeNull();
    });

    it("says Not started for a pending run", () => {
      mockState.migration = view({ planRun: runRef, runPhase: "Pending" });
      mockState.planRun = run("Pending", []);
      const { unmount } = renderTab();
      expect(fact("terms.started", latestRun())).toHaveTextContent(
        "terms.notStarted"
      );
      unmount();
      // A pending run may report no start at all.
      mockState.planRun = { ...run("Pending", []), startedAt: "" };
      renderTab();
      expect(fact("terms.started", latestRun())).toHaveTextContent(
        "terms.notStarted"
      );
    });

    it("with several plan runs, says it is the latest and links to the Plan runs tab", () => {
      succeeded();
      mockState.planRuns = [
        mockState.planRun as PlanRun,
        otherRun,
        // Another application's run: the query leaves it out.
        {
          ...otherRun,
          id: "3",
          applications: [{ id: 2, name: "Policy Administration" }],
        },
      ];
      renderTab(
        application(),
        createMockNotifications(),
        "/applications/1?tab=migration&keep=1"
      );
      const section = latestRun();
      expect(
        within(section).getByText("agentic.execution.latestOfPlanRuns", {
          exact: false,
        })
      ).toBeInTheDocument();
      expect(
        within(section).getByRole("link", {
          name: "agentic.execution.viewPlanRuns",
        })
      ).toHaveAttribute("href", "/applications/1?tab=plan-runs&keep=1");
      // The count is the Plan runs tab's query: this application's runs.
      expect(mockState.planRunsQuery).toEqual({
        planId: undefined,
        applicationId: 1,
      });
    });

    it("says nothing about other runs when there is one", () => {
      succeeded();
      mockState.planRuns = [mockState.planRun as PlanRun];
      renderTab();
      expect(
        screen.queryByText("agentic.execution.latestOfPlanRuns", {
          exact: false,
        })
      ).toBeNull();
      expect(
        screen.queryByRole("link", { name: "agentic.execution.viewPlanRuns" })
      ).toBeNull();
    });

    it("does not wait for the plan runs, and says nothing until they are read", () => {
      succeeded();
      mockState.planRuns = [mockState.planRun as PlanRun, otherRun];
      mockState.planRunsLoading = true;
      renderTab();
      expect(screen.queryByText("Loading...")).toBeNull();
      expect(
        within(fact("agentic.entity.planRun", latestRun())).getByRole("link")
      ).toHaveAttribute("href", "/plan-runs/1");
      expect(
        screen.queryByText("agentic.execution.latestOfPlanRuns", {
          exact: false,
        })
      ).toBeNull();
    });

    it("says nothing about other runs when the plan runs were never read", () => {
      succeeded();
      // A failed first read leaves no runs, like the real hook.
      mockState.planRuns = [];
      mockState.planRunsError = new Error("503");
      renderTab();
      expect(
        within(fact("agentic.entity.planRun", latestRun())).getByRole("link")
      ).toHaveAttribute("href", "/plan-runs/1");
      expect(
        screen.queryByText("agentic.execution.latestOfPlanRuns", {
          exact: false,
        })
      ).toBeNull();
      expect(
        screen.queryByRole("link", { name: "agentic.execution.viewPlanRuns" })
      ).toBeNull();
    });

    it("keeps the count from the last read when a refresh fails", () => {
      succeeded();
      mockState.planRuns = [mockState.planRun as PlanRun, otherRun];
      mockState.planRunsError = new Error("503");
      renderTab();
      expect(
        screen.getByRole("link", { name: "agentic.execution.viewPlanRuns" })
      ).toBeVisible();
    });

    it("keeps the latest run when no plan resolves for the next run", () => {
      mockState.migration = view({
        configured: false,
        plan: undefined,
        planRun: runRef,
        runPhase: "Succeeded",
        stages: [{ stageName: "Prepare proposal", phase: "Succeeded" }],
      });
      mockState.planRun = run("Succeeded", []);
      renderTab(application([{ id: 4, name: "Java EE Application" }]));
      expect(
        screen.getByRole("heading", {
          name: "agentic.execution.noMigrationPathTitle",
        })
      ).toBeInTheDocument();
      const section = latestRun();
      expect(
        within(fact("agentic.entity.planRun", section)).getByRole("link")
      ).toHaveAttribute("href", "/plan-runs/1");
      expect(fact("terms.targetBranch", section)).toHaveTextContent(
        "konveyor/agentic-migration"
      );
      expect(
        within(section).getByRole("grid", {
          name: "agentic.stageRunsTable.label",
        })
      ).toHaveTextContent("Prepare proposal");
    });
  });

  describe("before a run", () => {
    it("offers Run migration plan when the application is ready", () => {
      mockState.migration = view();
      renderTab();
      expect(screen.queryByText("agentic.entity.planRun")).toBeNull();
      expect(screen.queryByText("terms.targetBranch")).toBeNull();
      expect(
        screen.getByText("agentic.execution.noRunYet")
      ).toBeInTheDocument();
      screen
        .getByRole("button", { name: "agentic.execution.startMigration" })
        .click();
      expect(mockState.open).toHaveBeenCalled();
    });

    it("has no start without the run write scope", () => {
      mockState.canRun = false;
      mockState.migration = view();
      renderTab();
      expect(
        screen.getByText("agentic.execution.stagesAppearHere")
      ).toBeInTheDocument();
      expect(
        screen.queryByRole("button", {
          name: "agentic.execution.startMigration",
        })
      ).not.toBeInTheDocument();
    });

    it("says why it cannot start, and only before a run", () => {
      mockState.migration = view({
        preflight: "blocked",
        preflightReason: "A source control credential reference is missing.",
      });
      renderTab();
      expect(
        screen.getByRole("heading", {
          level: 2,
          name: /agentic\.execution\.cannotStartTitle/,
        })
      ).toBeInTheDocument();
      expect(
        screen.getByText("agentic.execution.stagesAppearHere")
      ).toBeInTheDocument();
    });

    it("shows no blocker during or after a run", () => {
      mockState.migration = view({
        planRun: runRef,
        runPhase: "Succeeded",
        preflight: "blocked",
        preflightReason: "Run #1 is already in progress.",
      });
      mockState.planRun = run("Succeeded", []);
      renderTab();
      expect(
        screen.queryByText("agentic.execution.cannotStartTitle")
      ).not.toBeInTheDocument();
    });
  });
});
