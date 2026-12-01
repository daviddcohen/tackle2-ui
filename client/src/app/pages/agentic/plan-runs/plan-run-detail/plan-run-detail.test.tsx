import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";

import { DevPaths } from "@app/Paths";
import {
  PlanRun,
  SkillsByStage,
  StageAgentRun,
  StageRun,
  StageSkill,
} from "@app/agentic";
import {
  agenticError,
  defaultReply,
  recordAgenticWrites,
  stubAgentic,
} from "@app/test-config/agentic-stubs";
import { withCapabilities } from "@app/test-config/capabilities";
import {
  act,
  render,
  screen,
  waitFor,
  within,
} from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import PlanRunDetail from "./plan-run-detail";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);
jest.mock("react-router-dom", () => jest.requireActual("react-router-dom"));

const mockGrantedScopes = { all: true };
jest.mock("@app/auth", () => ({
  ...jest.requireActual("@app/auth"),
  useHasSomeScopes: () => mockGrantedScopes.all,
}));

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

const run = (overrides: Partial<PlanRun>): PlanRun => ({
  id: "1",
  name: "Run #1: Java EE to Quarkus",
  planId: "1",
  planName: "Java EE to Quarkus",
  applications: [
    { id: 1, name: "Customer Management" },
    { id: 3, name: "Claims Processing" },
  ],
  status: "Running",
  targetBranch: "konveyor/agentic-migration",
  startedAt: "2026-11-10T10:06:00Z",
  stageRuns: [
    // A server that reports commits: none so far.
    stage(1, "Prepare proposal", "Running", {
      startedAt: "2026-11-10T10:06:00Z",
      commits: [],
    }),
    stage(2, "Migrate", "Pending"),
  ],
  skills: { stages: [], everyStage: [] },
  ...overrides,
});

const useRun = (planRun: PlanRun) =>
  stubAgentic(server, { planRuns: [planRun] });

const renderPage = () =>
  render(
    <MemoryRouter initialEntries={["/plan-runs/1"]}>
      <Routes>
        <Route path={DevPaths.planRunDetails} element={<PlanRunDetail />} />
      </Routes>
    </MemoryRouter>
  );

const fact = (term: string) => {
  const dt = screen
    .getAllByRole("term")
    .find((candidate) => candidate.textContent === term);
  if (dt == null) throw new Error(`No fact "${term}"`);
  return dt.nextElementSibling as HTMLElement;
};

const useAgentRuns = (agentRuns: StageAgentRun[]) =>
  stubAgentic(server, { stageAgentRuns: agentRuns });

beforeEach(() => {
  mockGrantedScopes.all = true;
  useAgentRuns([]);
});

describe("PlanRunDetail", () => {
  it("shows each stage's context window in the Stages table", async () => {
    // One application: the stage's one agent run (several: "Up to").
    useRun(run({ applications: [{ id: 1, name: "Customer Management" }] }));
    useAgentRuns([
      {
        name: "run-1-prepare-proposal",
        runId: "1",
        stageId: "1",
        phase: "Running",
        containers: ["agent"],
        usage: { contextUsed: 121_400, contextSize: 200_000 },
      },
    ]);
    renderPage();
    const bar = await screen.findByRole("progressbar", {
      name: "Context window of Prepare proposal",
    });
    expect(bar).toHaveAttribute("aria-valuetext", "121K of 200K tokens (60%)");
    const table = screen.getByRole("grid", { name: "Stages" });
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((header) => header.textContent)
    ).toEqual([
      "#",
      "Stage",
      "Agent",
      "Status",
      "Started",
      "Duration",
      "Context",
    ]);
    // The pending stage has no agent run yet.
    const pending = within(table).getAllByRole("row")[2];
    expect(within(pending).getAllByRole("cell")[6]).toHaveTextContent(
      "Not started"
    );
  });

  it("names the current stage and the start in the status line", async () => {
    useRun(run({}));
    renderPage();
    expect(
      await screen.findByText(
        /^Stage 1 of 2: Prepare proposal · Started November 10, 2026/
      )
    ).toBeInTheDocument();
    // Started is in the status line only, never a fact.
    expect(screen.getAllByRole("term").map((term) => term.textContent)).toEqual(
      [
        "Migration plan",
        "Applications",
        "Target branch",
        "Excluded for this run",
        "Duration",
        "Commits",
      ]
    );
  });

  it("says a pending run is waiting for its first stage", async () => {
    useRun(
      run({
        status: "Pending",
        stageRuns: [
          stage(2, "Migrate", "Pending"),
          stage(1, "Prepare proposal", "Pending"),
        ],
      })
    );
    renderPage();
    expect(
      await screen.findByText("Waiting to start. Prepare proposal runs first.")
    ).toBeInTheDocument();
    expect(fact("Duration")).toHaveTextContent("Not started");
    expect(fact("Commits")).toHaveTextContent("None");
  });

  it("says why a pending run waits to start, such as its plan not being ready", async () => {
    useRun(
      run({
        status: "Pending",
        waitingReason: 'AgentWorkflow "to-quarkus" is not Ready',
        stageRuns: [stage(1, "Prepare proposal", "Pending")],
      })
    );
    renderPage();
    expect(
      await screen.findByText(
        'Waiting to start: AgentWorkflow "to-quarkus" is not Ready'
      )
    ).toBeInTheDocument();
    expect(
      screen.queryByText("Waiting to start. Prepare proposal runs first.")
    ).toBeNull();
  });

  it("says why a started run is held, such as its plan not being ready", async () => {
    useRun(run({ heldReason: 'AgentWorkflow "to-quarkus" is not Ready' }));
    renderPage();
    expect(
      await screen.findByText(
        'On hold: AgentWorkflow "to-quarkus" is not Ready'
      )
    ).toBeInTheDocument();
    expect(screen.queryByText(/^Stage 1 of 2: Prepare proposal/)).toBeNull();
  });

  it("says why a run failed when no stage does, with no repository advice", async () => {
    // Its plan deleted mid-stage: the stage it was in ends with the run.
    useRun(
      run({
        status: "Failed",
        completedAt: "2026-11-10T10:20:00Z",
        failureReason: 'AgentWorkflow "to-quarkus" not found',
        stageRuns: [
          stage(1, "Prepare proposal", "Failed", {
            startedAt: "2026-11-10T10:06:00Z",
          }),
          stage(2, "Migrate", "Pending"),
        ],
      })
    );
    renderPage();
    // Each application's own run ended there, so the alert counts them.
    expect(
      await screen.findByRole("heading", {
        name: "Danger alert: Prepare proposal failed for 2 applications",
      })
    ).toBeInTheDocument();
    expect(
      screen.getByText('AgentWorkflow "to-quarkus" not found')
    ).toBeInTheDocument();
    expect(screen.queryByText(/application repositor/i)).toBeNull();
  });

  describe("a run that has not started", () => {
    const notStarted = run({
      status: "Pending",
      notStarted: true,
      waitingReason: 'AgentWorkflow "to-quarkus" is not Ready',
      stageRuns: [stage(1, "Prepare proposal", "Pending")],
    });

    it("deletes it, once confirmed, and goes to the plan runs", async () => {
      const user = userEvent.setup();
      useRun(notStarted);
      const writes = recordAgenticWrites(server, "planRuns", {
        delete: defaultReply,
      });
      render(
        <MemoryRouter initialEntries={["/plan-runs/1"]}>
          <Routes>
            <Route path={DevPaths.planRunDetails} element={<PlanRunDetail />} />
            <Route path={DevPaths.planRuns} element={<p>Plan runs list</p>} />
          </Routes>
        </MemoryRouter>
      );
      expect(
        await screen.findByText(
          'Waiting to start: AgentWorkflow "to-quarkus" is not Ready'
        )
      ).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "Actions" }));
      await user.click(screen.getByRole("menuitem", { name: "Delete" }));
      const dialog = screen.getByRole("dialog");
      expect(dialog).toHaveTextContent(
        "Run #1: Java EE to Quarkus will be deleted. It has not started, so nothing ran, and its applications can run a migration plan again. This action cannot be undone."
      );
      await user.click(within(dialog).getByRole("button", { name: "Delete" }));
      expect(await screen.findByText("Plan runs list")).toBeInTheDocument();
      expect(writes.delete).toEqual(["1-1", "1-3"]);
    });

    it("offers no Delete once the run started, or without the scope", async () => {
      useRun(run({}));
      const { unmount } = renderPage();
      await screen.findByText(/^Stage 1 of 2: Prepare proposal/);
      expect(screen.queryByRole("button", { name: "Actions" })).toBeNull();
      unmount();

      mockGrantedScopes.all = false;
      useRun(notStarted);
      renderPage();
      await screen.findByText(/^Waiting to start: /);
      expect(screen.queryByRole("button", { name: "Actions" })).toBeNull();
    });
  });

  it("says Not finished for a running duration it cannot read yet, Unavailable once it ended", async () => {
    // The awaiting stage has no agent message to stop the clock.
    useRun(
      run({
        status: "AwaitingApproval",
        stageRuns: [
          stage(1, "Prepare proposal", "AwaitingApproval", {
            startedAt: "2026-11-10T10:06:00Z",
          }),
          stage(2, "Migrate", "Pending"),
        ],
      })
    );
    const { unmount } = renderPage();
    await waitFor(() =>
      expect(fact("Duration")).toHaveTextContent("Not finished")
    );
    unmount();

    // A run that ended without a completion time: its duration is unknown.
    useRun(
      run({
        status: "Failed",
        stageRuns: [
          stage(1, "Prepare proposal", "Failed", {
            startedAt: "2026-11-10T10:06:00Z",
          }),
        ],
      })
    );
    renderPage();
    await waitFor(() =>
      expect(fact("Duration")).toHaveTextContent("Unavailable")
    );
  });

  it("gives a succeeded run its start and completion, and its commit total", async () => {
    useRun(
      run({
        status: "Succeeded",
        completedAt: "2026-11-10T12:21:00Z",
        stageRuns: [
          stage(1, "Prepare proposal", "Succeeded", {
            commits: [{ hash: "a", message: "A", stageName: "x" }],
          }),
          stage(2, "Migrate", "Succeeded", {
            commits: [
              { hash: "b", message: "B", stageName: "y" },
              { hash: "c", message: "C", stageName: "y" },
            ],
          }),
        ],
      })
    );
    renderPage();
    expect(
      await screen.findByText(
        /^Started November 10, 2026 .* · Completed November 10, 2026/
      )
    ).toBeInTheDocument();
    expect(fact("Duration")).toHaveTextContent("2h 15m");
    expect(fact("Commits")).toHaveTextContent("3");
  });

  it("says None for no commits and Unavailable when a started stage reports none", async () => {
    useRun(
      run({
        stageRuns: [
          stage(1, "Prepare proposal", "Succeeded", { commits: [] }),
          stage(2, "Migrate", "Running", { commits: [] }),
        ],
      })
    );
    const { unmount } = renderPage();
    await waitFor(() => expect(fact("Commits")).toHaveTextContent("None"));
    unmount();

    // The server does not report the commits of a stage that ran: the total
    // is unknown, never "None".
    useRun(
      run({
        stageRuns: [
          stage(1, "Prepare proposal", "Succeeded", {
            commits: [{ hash: "a", message: "A", stageName: "x" }],
          }),
          stage(2, "Migrate", "Running"),
        ],
      })
    );
    renderPage();
    await waitFor(() =>
      expect(fact("Commits")).toHaveTextContent("Unavailable")
    );
  });

  it("hides the Commits fact when the server reports no run results", async () => {
    withCapabilities({ runResults: false });
    // A started stage with no commits: Unavailable with run results.
    useRun(run({ stageRuns: [stage(1, "Prepare proposal", "Running")] }));
    renderPage();
    await screen.findByRole("heading", { level: 1 });
    expect(screen.getAllByRole("term").map((term) => term.textContent)).toEqual(
      [
        "Migration plan",
        "Applications",
        "Target branch",
        "Excluded for this run",
        "Duration",
      ]
    );
  });

  it("links the plan and each application from the facts", async () => {
    useRun(run({}));
    renderPage();
    await screen.findByRole("heading", { level: 1 });
    expect(
      within(fact("Migration plan")).getByRole("link", {
        name: "Java EE to Quarkus",
      })
    ).toHaveAttribute("href", "/migration-plans/1");
    expect(
      within(fact("Applications"))
        .getAllByRole("link")
        .map((link) => link.getAttribute("href"))
    ).toEqual(["/applications/1", "/applications/3"]);
    expect(fact("Target branch")).toHaveTextContent(
      "konveyor/agentic-migration"
    );
  });

  it("names the target profile each application ran on, when the run reports it", async () => {
    useRun(
      run({
        applications: [
          { id: 1, name: "Customer Management" },
          { id: 3, name: "Claims Processing" },
          { id: 15, name: "Inventory Service" },
        ],
        targetProfiles: [
          {
            application: { id: 1, name: "Customer Management" },
            targetProfile: { id: 11, name: "Quarkus 3.x" },
            archetype: { id: 1, name: "Java EE Application" },
          },
          {
            application: { id: 3, name: "Claims Processing" },
            targetProfile: null,
          },
          {
            application: { id: 15, name: "Inventory Service" },
            targetProfile: { id: 41, name: ".NET 8 on OpenShift" },
          },
        ],
      })
    );
    renderPage();
    await screen.findByRole("heading", { level: 1 });
    const items = within(fact("Applications")).getAllByRole("listitem");
    expect(items.map((item) => item.textContent)).toEqual([
      "Customer Management (Quarkus 3.x)",
      "Claims Processing (no target profile)",
      "Inventory Service (.NET 8 on OpenShift)",
    ]);
    expect(
      within(items[0])
        .getAllByRole("link")
        .map((link) => [link.textContent, link.getAttribute("href")])
    ).toEqual([
      ["Customer Management", "/applications/1"],
      ["Quarkus 3.x", "/archetypes/1/target-profiles#target-profile-11"],
    ]);
    expect(
      within(items[1])
        .getAllByRole("link")
        .map((link) => link.textContent)
    ).toEqual(["Claims Processing"]);
    // A profile without a known archetype stays text.
    expect(
      within(items[2])
        .getAllByRole("link")
        .map((link) => link.textContent)
    ).toEqual(["Inventory Service"]);
  });

  it("keeps the application labels when the run does not report target profiles", async () => {
    useRun(run({}));
    renderPage();
    await screen.findByRole("heading", { level: 1 });
    // Labels, as before: no profile in brackets.
    expect(fact("Applications")).not.toHaveTextContent("(");
    expect(
      within(fact("Applications"))
        .getAllByRole("link")
        .map((link) => link.textContent)
    ).toEqual(["Customer Management", "Claims Processing"]);
  });

  const javaCoder = { id: "9", name: "Java Code Migrator" };
  const javaEE = { id: 1, name: "Java EE Application" };
  const quarkus = { id: 11, name: "Quarkus 3.x" };
  const claims = { id: 3, name: "Claims Processing" };
  const customers = { id: 1, name: "Customer Management" };

  const stageSkill = (
    id: string,
    name: string,
    from: StageSkill["from"],
    excluded = false
  ): StageSkill => ({
    skill: { id, name },
    loadPolicy: "skill",
    from,
    excluded,
  });

  /** Run #1's snapshot: two stages, then each application's Every stage. */
  const snapshot = (
    applications: { id: number; name: string }[]
  ): SkillsByStage => ({
    stages: [
      {
        order: 1,
        name: "Prepare proposal",
        agent: { id: "1", name: "Prepare proposal Agent" },
        stageId: "1",
        skills: [],
      },
      {
        order: 2,
        name: "Migrate",
        agent: javaCoder,
        stageId: "2",
        skills: [
          stageSkill(
            "20",
            "Spring Boot to Quarkus migration",
            [{ kind: "agent", agent: javaCoder }],
            true
          ),
        ],
      },
    ],
    everyStage: applications.map((application) => ({
      application,
      skills: [
        stageSkill("3", "Quarkus best practices", [
          { kind: "targetProfile", targetProfile: quarkus, archetype: javaEE },
        ]),
        ...(application.id === claims.id
          ? [
              stageSkill("8", "EJB to CDI conversion patterns", [
                { kind: "application", application: claims },
              ]),
            ]
          : []),
      ],
    })),
  });

  const skillsTable = () =>
    screen.findByRole("grid", { name: "Skills by stage" });

  it("leaves Skills by stage out on a server that reports no run's skills", async () => {
    withCapabilities({ runSkills: false });
    useRun(run({ skills: undefined }));
    renderPage();
    expect(
      await screen.findByRole("heading", { level: 2, name: "Stages" })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { level: 2, name: "Skills by stage" })
    ).toBeNull();
    expect(
      screen.queryByText("This server does not report the skills of a run yet.")
    ).toBeNull();
  });

  it("says Unavailable, with why, when the run reports no skills", async () => {
    useRun(run({ skills: undefined }));
    renderPage();
    expect(
      await screen.findByRole("heading", { level: 2, name: "Skills by stage" })
    ).toBeInTheDocument();
    expect(screen.getByText("Unavailable")).toBeInTheDocument();
    expect(
      screen.getByText("This server does not report the skills of a run yet.")
    ).toBeInTheDocument();
    expect(screen.queryByRole("grid", { name: "Skills by stage" })).toBeNull();
    // No snapshot: no sentence about how it was worked out.
    expect(screen.queryByText(/^Worked out when the run started/)).toBeNull();
  });

  it("shows each stage, then each application's Every stage group", async () => {
    useRun(run({ skills: snapshot([customers, claims]) }));
    renderPage();
    const table = await skillsTable();
    expect(
      within(table)
        .getAllByRole("heading", { level: 3 })
        .map((heading) => heading.textContent)
    ).toEqual([
      "Stage 1: Prepare proposal",
      "Stage 2: Migrate",
      "Every stage: Customer Management",
      "Every stage: Claims Processing",
    ]);
    // The section sentence, then the attribution once: two applications.
    expect(
      screen.getByText(
        "Worked out when the run started. Each stage's agent reads its own skills when the stage starts, so a change to that agent before then can change what the stage gets. An application's archetype, target profile and own skills go to that application only."
      )
    ).toBeInTheDocument();
    expect(
      within(table).getByRole("row", {
        name: /Spring Boot to Quarkus migration/,
      })
    ).toHaveTextContent("Excluded");
    // Under "Every stage: Claims Processing" its own skill reads "This
    // application", as on the Migration tab.
    expect(
      within(table).getByRole("row", { name: /EJB to CDI conversion/ })
    ).toHaveTextContent("This application");
    // The application's group title links to its Skills tab.
    expect(
      within(
        within(table).getByRole("heading", {
          name: "Every stage: Claims Processing",
        })
      ).getByRole("link")
    ).toHaveAttribute("href", "/applications/3?tab=skills");
  });

  it("links keeping each link's own query and anchor", async () => {
    useRun(run({ skills: snapshot([claims]) }));
    renderPage();
    const table = await skillsTable();
    expect(
      within(table).getByRole("link", { name: "Quarkus best practices" })
    ).toHaveAttribute("href", "/skills/3");
    expect(
      within(table).getByRole("link", { name: "Quarkus 3.x" })
    ).toHaveAttribute(
      "href",
      "/archetypes/1/target-profiles#target-profile-11"
    );
    expect(
      within(table).getAllByRole("link", { name: "Claims Processing" })[0]
    ).toHaveAttribute("href", "/applications/3?tab=skills");
    // A run's target profiles can belong to several archetypes: each names
    // its archetype.
    expect(
      within(table).getByRole("row", { name: /Quarkus best practices/ })
    ).toHaveTextContent("Quarkus 3.x (Java EE Application)");
  });

  it("says the section sentence without the attribution for one application", async () => {
    useRun(run({ applications: [claims], skills: snapshot([claims]) }));
    renderPage();
    await skillsTable();
    expect(
      screen.getByText(
        "Worked out when the run started. Each stage's agent reads its own skills when the stage starts, so a change to that agent before then can change what the stage gets."
      )
    ).toBeInTheDocument();
  });

  it("lists the run's own exclusions as a fact and labels each excluded row by who excluded it", async () => {
    const skills = snapshot([claims]);
    // The plan excludes stage 2's skill; the run excluded the application's
    // own skill: its row is marked too.
    skills.everyStage[0].skills[1].excluded = true;
    useRun(
      run({
        applications: [claims],
        skills,
        excludedSkills: [{ id: "8", name: "EJB to CDI conversion patterns" }],
      })
    );
    renderPage();
    const table = await skillsTable();
    const fact = screen
      .getByText("Excluded for this run", { selector: "dt *, dt" })
      .closest("div") as HTMLElement;
    expect(
      within(fact).getByRole("link", { name: "EJB to CDI conversion patterns" })
    ).toHaveAttribute("href", expect.stringContaining("/skills/8"));
    expect(
      within(table).getByRole("row", { name: /EJB to CDI conversion patterns/ })
    ).toHaveTextContent("Excluded for this run");
    expect(within(table).getByText("Excluded by plan")).toBeInTheDocument();
    expect(screen.queryByText(/^Excluded for this run only/)).toBeNull();
  });

  it("says None for the run's own exclusions when it has none", async () => {
    useRun(run({ applications: [claims], skills: snapshot([claims]) }));
    renderPage();
    await skillsTable();
    const fact = screen
      .getByText("Excluded for this run", { selector: "dt *, dt" })
      .closest("div") as HTMLElement;
    expect(fact).toHaveTextContent("None");
  });

  it("has no exclusions fact when the server reports no snapshot", async () => {
    useRun(run({ applications: [claims], skills: undefined }));
    renderPage();
    expect(await screen.findByText("Unavailable")).toBeInTheDocument();
    expect(screen.queryByText("Excluded for this run")).toBeNull();
  });

  it("keeps every group open with three applications", async () => {
    const applications = [11, 12, 13].map((id) => ({
      id,
      name: `Application ${id}`,
    }));
    useRun(run({ applications, skills: snapshot(applications) }));
    renderPage();
    const table = await skillsTable();
    for (const toggle of within(table).getAllByRole("button", {
      name: / Details$/,
    }))
      expect(toggle).toHaveAttribute("aria-expanded", "true");
  });

  it("starts the Every stage groups collapsed above three applications", async () => {
    const applications = [11, 12, 13, 14].map((id) => ({
      id,
      name: `Application ${id}`,
    }));
    useRun(run({ applications, skills: snapshot(applications) }));
    renderPage();
    const table = await skillsTable();
    const expanded = (name: string) =>
      within(table)
        .getByRole("button", { name: `${name} Details` })
        .getAttribute("aria-expanded");
    expect(expanded("Stage 2: Migrate")).toBe("true");
    expect(expanded("Every stage: Application 11")).toBe("false");
    expect(within(table).getAllByText("1 skill")).toHaveLength(4);
  });

  it("offers no decision without the scope to approve", async () => {
    mockGrantedScopes.all = false;
    useRun(
      run({
        status: "AwaitingApproval",
        stageRuns: [
          stage(1, "Prepare proposal", "AwaitingApproval", {
            requiresApproval: true,
            startedAt: "2026-11-10T10:06:00Z",
          }),
          stage(2, "Migrate", "Pending"),
        ],
      })
    );
    renderPage();
    expect(
      await screen.findByText(
        "Prepare proposal Agent finished Prepare proposal. Waiting for approval."
      )
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Approve and continue" })
    ).toBeNull();
  });

  it("says Not run for the stages a failed run never started", async () => {
    useRun(
      run({
        applications: [{ id: 1, name: "Customer Management" }],
        status: "Failed",
        stageRuns: [
          stage(1, "Prepare proposal", "Failed", { output: "Error: boom" }),
          stage(2, "Migrate", "Pending"),
        ],
      })
    );
    renderPage();
    const migrate = (
      await screen.findByRole("link", { name: "Migrate" })
    ).closest("tr") as HTMLElement;
    expect(migrate).toHaveTextContent("Not run");
    expect(migrate).not.toHaveTextContent("Pending");
  });

  it("offers Run migration plan on a failed run only with the scope", async () => {
    // On one application: the Hub reads a failure from the stage's agent
    // run, which on several would name the application that failed.
    const failed = run({
      applications: [{ id: 1, name: "Customer Management" }],
      status: "Failed",
      stageRuns: [
        stage(1, "Prepare proposal", "Failed", { output: "Error: boom" }),
        stage(2, "Migrate", "Pending"),
      ],
    });
    useRun(failed);
    const { unmount } = renderPage();
    expect(
      await screen.findByRole("button", { name: "Run migration plan" })
    ).toBeInTheDocument();
    // A failure is read in the stage's saved log.
    expect(screen.getByRole("link", { name: "Review stage" })).toHaveAttribute(
      "href",
      "/plan-runs/1/stages/1?tab=logs"
    );
    unmount();

    mockGrantedScopes.all = false;
    renderPage();
    expect(await screen.findByText("Error: boom")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Run migration plan" })
    ).toBeNull();
  });

  it("names the application that failed, and reviews its agent run", async () => {
    useRun(
      run({
        status: "Failed",
        stageRuns: [
          stage(1, "Prepare proposal", "Failed", { output: "Error: boom" }),
          stage(2, "Migrate", "Pending"),
        ],
      })
    );
    useAgentRuns(
      [
        { id: 1, name: "Customer Management", phase: "Succeeded" as const },
        { id: 3, name: "Claims Processing", phase: "Failed" as const },
      ].map(({ id, name, phase }) => ({
        name: `run-1-prepare-proposal-app-${id}`,
        runId: "1",
        stageId: "1",
        application: { id, name },
        phase,
        containers: ["agent"],
      }))
    );
    renderPage();
    expect(
      await screen.findByRole("heading", {
        name: "Danger alert: Prepare proposal failed for Claims Processing",
      })
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Review stage" })).toHaveAttribute(
      "href",
      "/plan-runs/1/stages/1?tab=logs&application=3"
    );
  });

  it("names every application that failed, and whose reason it shows", async () => {
    // The stage output is the first failed agent run's reason.
    useRun(
      run({
        status: "Failed",
        stageRuns: [
          stage(1, "Prepare proposal", "Failed", { output: "Error: boom" }),
          stage(2, "Migrate", "Pending"),
        ],
      })
    );
    useAgentRuns(
      [
        { id: 1, name: "Customer Management" },
        { id: 3, name: "Claims Processing" },
      ].map(({ id, name }) => ({
        name: `run-1-prepare-proposal-app-${id}`,
        runId: "1",
        stageId: "1",
        application: { id, name },
        phase: "Failed" as const,
        containers: ["agent"],
      }))
    );
    renderPage();
    expect(
      await screen.findByText("Customer Management: Error: boom")
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", {
        name: "Danger alert: Prepare proposal failed for 2 applications",
      })
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "It failed for Customer Management and Claims Processing."
      )
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Review stage" })).toHaveAttribute(
      "href",
      "/plan-runs/1/stages/1?tab=logs&application=1"
    );
  });

  it("names an application whose agent run was deleted among those that failed", async () => {
    // Claims Processing's AgentRun was deleted: its own run failed the
    // stage, and it has no agent run to read.
    useRun(
      run({
        status: "Failed",
        stageRuns: [
          // No stage output: with one, the test data would give Claims
          // Processing an agent run of its own.
          stage(1, "Prepare proposal", "Failed", {
            applicationStatuses: [
              { applicationId: 1, status: "Failed", runEnded: true },
              { applicationId: 3, status: "Failed", runEnded: true },
            ],
          }),
          stage(2, "Migrate", "Pending"),
        ],
      })
    );
    useAgentRuns([
      {
        name: "run-1-prepare-proposal-app-1",
        runId: "1",
        stageId: "1",
        application: { id: 1, name: "Customer Management" },
        phase: "Failed" as const,
        containers: ["agent"],
      },
    ]);
    renderPage();
    expect(
      await screen.findByRole("heading", {
        name: "Danger alert: Prepare proposal failed for 2 applications",
      })
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "It failed for Customer Management and Claims Processing."
      )
    ).toBeInTheDocument();
  });

  it("opens a failed stage on Details on a server without logs", async () => {
    withCapabilities({ agentRunLogs: false });
    useRun(
      run({
        applications: [{ id: 1, name: "Customer Management" }],
        status: "Failed",
        stageRuns: [
          stage(1, "Prepare proposal", "Failed", { output: "Error: boom" }),
          stage(2, "Migrate", "Pending"),
        ],
      })
    );
    renderPage();
    expect(
      await screen.findByRole("link", { name: "Review stage" })
    ).toHaveAttribute("href", "/plan-runs/1/stages/1");
  });

  it("moves focus to the status line once an approval is done", async () => {
    const user = userEvent.setup();
    const awaitingRun = run({
      status: "AwaitingApproval",
      stageRuns: [
        stage(1, "Prepare proposal", "AwaitingApproval", {
          requiresApproval: true,
          startedAt: "2026-11-10T10:06:00Z",
          commits: [],
        }),
        stage(2, "Migrate", "Pending"),
      ],
    });
    useRun(awaitingRun);
    const writes = recordAgenticWrites(server, "planRuns", {
      approve: () => awaitingRun as never,
    });
    renderPage();
    await user.click(
      await screen.findByRole("button", { name: "Approve and continue" })
    );
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Approve and continue",
      })
    );
    await waitFor(() =>
      expect(writes.approve).toEqual([{ runId: "1", stageId: "1" }])
    );
    const statusLine = screen
      .getByText(/^Stage 1 of 2: Prepare proposal/)
      .closest("[tabindex='-1']");
    await waitFor(() => expect(statusLine).toHaveFocus());
    // It keeps focus once the dialog's close animation ends.
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(statusLine).toHaveFocus();
  });

  describe("live approvals", () => {
    beforeEach(() => withCapabilities({ stageApproval: false }));

    const gated = run({
      stageRuns: [
        stage(1, "Prepare proposal", "Running", {
          startedAt: "2026-11-10T10:06:00Z",
          requiresApproval: true,
        }),
        stage(2, "Migrate", "Pending"),
      ],
    });

    it("points to the stage page, where the requests of a running gated stage show", async () => {
      useRun(gated);
      renderPage();
      const title = await screen.findByRole("heading", {
        name: "Info alert: Prepare proposal asks for approval before each action",
      });
      const alert = title.closest(".pf-v6-c-alert") as HTMLElement;
      expect(alert).toHaveTextContent(
        "Its requests show on its stage page. While nobody has that page open, they are denied."
      );
      expect(
        within(alert).getByRole("link", { name: "View stage" })
      ).toHaveAttribute("href", "/plan-runs/1/stages/1");
    });

    it.each<[string, PlanRun, boolean?]>([
      [
        "a stage that does not require approval",
        run({
          stageRuns: [
            stage(1, "Prepare proposal", "Running", {
              startedAt: "2026-11-10T10:06:00Z",
            }),
          ],
        }),
      ],
      [
        "a gated stage that finished",
        run({
          status: "Succeeded",
          stageRuns: [
            stage(1, "Prepare proposal", "Succeeded", {
              startedAt: "2026-11-10T10:06:00Z",
              requiresApproval: true,
            }),
          ],
        }),
      ],
      ["a user without the live session scope", gated, false],
    ])("points nowhere for %s", async (_, planRun, granted = true) => {
      mockGrantedScopes.all = granted;
      useRun(planRun);
      renderPage();
      await screen.findByRole("heading", { level: 1 });
      expect(
        screen.queryByText(/asks for approval before each action/)
      ).toBeNull();
    });

    it("points nowhere where approvals are recorded", async () => {
      withCapabilities({ stageApproval: true });
      useRun(gated);
      renderPage();
      await screen.findByRole("heading", { level: 1 });
      expect(
        screen.queryByText(/asks for approval before each action/)
      ).toBeNull();
    });
  });
});

describe("PlanRunDetail through a Hub outage", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  const advance = async (ms: number) => {
    for (let elapsed = 0; elapsed < ms; elapsed += 1000) {
      await act(async () => {
        await jest.advanceTimersByTimeAsync(1000);
      });
    }
  };

  it("keeps the run it read, says it could not be refreshed, and catches up once the Hub answers", async () => {
    // The query logs its failures.
    const consoleError = jest
      .spyOn(console, "error")
      .mockImplementation(() => {});
    let hub: "running" | "down" | "finished" = "running";
    stubAgentic(server, {
      planRuns: () =>
        hub === "down"
          ? agenticError(503, "The Hub is restarting.")
          : [
              run({
                applications: [{ id: 1, name: "Customer Management" }],
                status: hub === "running" ? "Running" : "Succeeded",
              }),
            ],
    });
    renderPage();
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Run #1: Java EE to Quarkus",
      })
    ).toBeInTheDocument();

    hub = "down";
    await advance(7000);
    expect(
      await screen.findByRole("heading", {
        name: /The information shown could not be refreshed/,
      })
    ).toBeInTheDocument();
    expect(screen.getByText("The Hub is restarting.")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "Run #1: Java EE to Quarkus",
      })
    ).toBeInTheDocument();

    // No focus, reload or click: the next poll reads the run again.
    hub = "finished";
    await advance(6000);
    await waitFor(() =>
      expect(
        screen.queryByRole("heading", {
          name: /The information shown could not be refreshed/,
        })
      ).toBeNull()
    );
    consoleError.mockRestore();
  });
});
