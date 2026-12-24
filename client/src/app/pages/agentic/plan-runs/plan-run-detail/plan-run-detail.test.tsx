import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw/http";
import { MemoryRouter, Route, Routes } from "react-router";

import { DevPaths } from "@app/Paths";
import { PlanRun, SkillsByStage, StageRun } from "@app/agentic";
import { HUB_AGENTIC_PATHS } from "@app/api/rest/agentic/paths";
import { NotificationsContext } from "@app/components/NotificationsContext";
import {
  agenticError,
  recordAgenticWrites,
  stubAgentic,
  stubAgenticError,
} from "@app/test-config/agentic-stubs";
import {
  withCapabilities,
  withoutCapabilities,
} from "@app/test-config/capabilities";
import { createLocationProbe } from "@app/test-config/location-probe";
import {
  act,
  createMockNotifications,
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
jest.mock("react-router", () => jest.requireActual("react-router"));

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
  stageId: name.toLowerCase().replace(/ /g, "-"),
  name,
  agent: { id: String(order), name: `${name} Agent` },
  instructions: "",
  requiresApproval: false,
  order,
  status,
  ...overrides,
});

const CUSTOMERS_RUN = "java-ee-to-quarkus-x7k2p";
const CLAIMS_RUN = "java-ee-to-quarkus-b9m4q";
const INVENTORY_RUN = "java-ee-to-quarkus-q2w8z";

/**
 * A run of Java EE to Quarkus named `runName` on one application: two
 * stages, Prepare proposal then Migrate.
 */
const runOf = (
  runName: string,
  application: { id: number; name: string },
  status: PlanRun["status"],
  overrides: Partial<PlanRun> = {}
): PlanRun => {
  const [first, second]: StageRun["status"][] =
    status === "Succeeded"
      ? ["Succeeded", "Succeeded"]
      : status === "Failed"
        ? ["Failed", "Pending"]
        : ["Succeeded", status];
  return {
    name: runName,
    plan: { id: "1", name: "Java EE to Quarkus" },
    application,
    status,
    targetBranch: "konveyor/agentic-migration",
    createdAt: "2026-11-10T10:05:00Z",
    startedAt: "2026-11-10T10:06:00Z",
    ...(status === "Succeeded" ? { completedAt: "2026-11-10T10:36:00Z" } : {}),
    stageRuns: [
      stage(1, "Prepare proposal", first, {
        startedAt: "2026-11-10T10:06:00Z",
        completedAt: "2026-11-10T10:15:00Z",
        ...(first === "Failed"
          ? { output: "Error: Unable to resolve dependency tree." }
          : {}),
      }),
      stage(2, "Migrate", second, {
        requiresApproval: true,
        ...(second !== "Pending" ? { startedAt: "2026-11-10T10:20:00Z" } : {}),
        ...(second === "Succeeded"
          ? { completedAt: "2026-11-10T10:36:00Z" }
          : {}),
      }),
    ],
    ...overrides,
  };
};

/** What the Migrate stage's agent got. */
const skills: SkillsByStage = {
  stages: [
    {
      order: 2,
      name: "Migrate",
      agent: { id: "2", name: "Migrate Agent" },
      stageId: "migrate",
      skills: [
        {
          skill: { id: "10", name: "Quarkus migration" },
          loadPolicy: "skill",
          from: [{ kind: "agent", agent: { id: "2", name: "Migrate Agent" } }],
          excluded: false,
        },
      ],
    },
  ],
  everyStage: [],
};

/** Three runs of one start: one waits, one failed, one succeeded. */
const threeRuns = [
  runOf(
    CUSTOMERS_RUN,
    { id: 1, name: "Customer Management" },
    "AwaitingApproval"
  ),
  runOf(CLAIMS_RUN, { id: 2, name: "Claims Processing" }, "Failed", {
    failureReason: "Stage Prepare proposal failed.",
  }),
  runOf(INVENTORY_RUN, { id: 3, name: "Inventory Service" }, "Succeeded"),
];

const BRANCH_URL =
  "https://github.com/konveyor/example-applications/tree/konveyor/agentic-migration";

const probe = createLocationProbe();

const renderPage = (name: string, search = "") => {
  const notifications = createMockNotifications();
  render(
    <NotificationsContext.Provider value={notifications}>
      <MemoryRouter initialEntries={[`/plan-runs/${name}${search}`]}>
        <Routes>
          <Route path={DevPaths.planRunDetails} element={<PlanRunDetail />} />
        </Routes>
        <probe.LocationProbe />
      </MemoryRouter>
    </NotificationsContext.Provider>
  );
  return notifications;
};

const trailLinks = () =>
  within(screen.getByRole("navigation", { name: "Breadcrumb" }))
    .getAllByRole("link")
    .map((link) => [link.textContent, link.getAttribute("href")]);

/** The value of the fact named `term`: terms and values pair in order. */
const fact = (term: string) => {
  const index = screen
    .getAllByRole("term")
    .findIndex((candidate) => candidate.textContent?.trim() === term);
  if (index < 0) throw new Error(`No fact "${term}"`);
  return screen.getAllByRole("definition")[index];
};

/** The terms of the page's facts, in order. */
const factTerms = () =>
  screen.queryAllByRole("term").map((term) => term.textContent?.trim());

/** Every request the page makes in this test, as method and path. */
let requests: string[] = [];
const recordRequest = ({ request }: { request: Request }) => {
  requests.push(`${request.method} ${new URL(request.url).pathname}`);
};
beforeEach(() => {
  requests = [];
  server.events.on("request:start", recordRequest);
});
afterEach(() => server.events.removeListener("request:start", recordRequest));

beforeEach(() => {
  mockGrantedScopes.all = true;
});

describe("PlanRunDetail", () => {
  it("is titled by the run under the trail of the plan runs, with its status line", async () => {
    stubAgentic(server, { planRuns: threeRuns });
    renderPage(CUSTOMERS_RUN);
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: `Plan run ${CUSTOMERS_RUN}`,
      })
    ).toBeInTheDocument();
    expect(trailLinks()).toEqual([["Plan runs", "/plan-runs"]]);
    expect(screen.getAllByText("Migrate needs approval")).toHaveLength(1);
    expect(screen.getByText(/^Started 2026-11-10 10:06/)).toBeInTheDocument();
  });

  it("opens on Details: the run's facts, then its stages, each linking to its stage page", async () => {
    stubAgentic(server, {
      planRuns: [
        {
          ...threeRuns[2],
          targetProfile: { id: 11, name: "Quarkus 3.x" },
          archetype: { id: 1, name: "Java EE Application" },
          modelId: "gpt",
        },
      ],
      models: [
        {
          id: "gpt",
          name: "GPT",
          provider: { id: "1", name: "Acme" },
          model: "gpt",
          verificationStatus: "verified",
          isOrganizationDefault: false,
        },
      ],
    });
    renderPage(INVENTORY_RUN);
    await screen.findByRole("heading", {
      level: 1,
      name: `Plan run ${INVENTORY_RUN}`,
    });
    expect(screen.getByRole("tab", { name: "Details" })).toHaveAttribute(
      "aria-selected",
      "true"
    );
    expect(factTerms()).toEqual([
      "Application",
      "Migration plan",
      "Target profile",
      "Model",
      "Target branch",
      "Duration",
      "Commits",
    ]);
    expect(await within(fact("Model")).findByText("GPT")).toBeInTheDocument();
    expect(
      within(fact("Application")).getByRole("link", {
        name: "Inventory Service",
      })
    ).toHaveAttribute("href", "/applications/3");
    expect(
      within(fact("Migration plan")).getByRole("link", {
        name: "Java EE to Quarkus",
      })
    ).toHaveAttribute("href", "/migration-plans/1");
    // Only the profile name is the link; its archetype follows as text.
    expect(fact("Target profile")).toHaveTextContent(
      /^Quarkus 3\.x \(Java EE Application\)$/
    );
    expect(
      within(fact("Target profile")).getByRole("link", { name: "Quarkus 3.x" })
    ).toHaveAttribute(
      "href",
      "/archetypes/1/target-profiles#target-profile-11"
    );
    expect(fact("Target branch")).toHaveTextContent(
      "konveyor/agentic-migration"
    );
    expect(fact("Duration")).toHaveTextContent("30m");

    const table = screen.getByRole("grid", { name: "Stages" });
    expect(
      within(table).getByRole("link", { name: "Prepare proposal" })
    ).toHaveAttribute(
      "href",
      `/plan-runs/${INVENTORY_RUN}/stages/prepare-proposal`
    );
    expect(within(table).getAllByText("Succeeded")).toHaveLength(2);
    // A succeeded run needs nothing.
    expect(screen.queryByText(/needs approval|failed/)).toBeNull();
  });

  it("shows the skills each stage got on the Skills tab, an excluded one labelled by who left it out", async () => {
    const user = userEvent.setup();
    const excluded = (id: string, name: string) => ({
      ...skills.stages[0].skills[0],
      skill: { id, name },
      excluded: true,
    });
    stubAgentic(server, {
      planRuns: [
        {
          ...threeRuns[0],
          excludedSkills: [{ id: "11", name: "Run choice" }],
          skills: {
            stages: [
              {
                ...skills.stages[0],
                skills: [
                  ...skills.stages[0].skills,
                  excluded("11", "Run choice"),
                  excluded("12", "Plan choice"),
                ],
              },
            ],
            everyStage: [],
          },
        },
      ],
    });
    renderPage(CUSTOMERS_RUN);
    await user.click(await screen.findByRole("tab", { name: "Skills" }));
    expect(probe.location().search).toBe("?tab=skills");
    await screen.findByText("Quarkus migration");
    const table = screen.getByRole("grid", { name: "Skills by stage" });
    const row = (name: string) =>
      within(table).getByText(name).closest("tr") as HTMLElement;
    expect(row("Quarkus migration")).not.toHaveTextContent("Excluded");
    expect(row("Run choice")).toHaveTextContent("Excluded for this run");
    expect(row("Plan choice")).toHaveTextContent("Excluded by plan");
    // What the run needs from a person shows on every tab.
    expect(screen.getByRole("button", { name: "Approve" })).toBeVisible();
  });

  it("has no tabs, with every capability off", async () => {
    // A read the previous test's page started as it ended arrives first.
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    requests = [];
    withoutCapabilities();
    stubAgentic(server, { planRuns: threeRuns });
    renderPage(INVENTORY_RUN, "?tab=skills");
    await screen.findByRole("heading", {
      level: 1,
      name: `Plan run ${INVENTORY_RUN}`,
    });
    // Details alone, whatever the link asks for.
    expect(screen.queryByRole("tablist")).toBeNull();
    // No Commits: the server reports no stage commits.
    expect(factTerms()).toEqual([
      "Application",
      "Migration plan",
      "Target branch",
      "Duration",
    ]);
    expect(screen.getByRole("grid", { name: "Stages" })).toBeInTheDocument();
    // Run again reads the application and the Hub's credentials, as the
    // wizard does, to say why it is off.
    const served = [
      ...Object.values(HUB_AGENTIC_PATHS),
      "/hub/applications",
      "/hub/identities",
    ];
    await waitFor(() => expect(requests.length).toBeGreaterThan(0));
    expect(
      requests.filter(
        (request) =>
          !served.some((path) => request.split(" ")[1].startsWith(path))
      )
    ).toEqual([]);
  });

  it("says why a run that has not started waits", async () => {
    const reason = 'AgentWorkflow "java-ee-to-quarkus" is not Ready';
    stubAgentic(server, {
      planRuns: [
        runOf(
          CUSTOMERS_RUN,
          { id: 1, name: "Customer Management" },
          "Pending",
          { startedAt: undefined, waitingReason: reason }
        ),
      ],
    });
    renderPage(CUSTOMERS_RUN);
    expect(
      await screen.findByText(`Waiting to start: ${reason}`)
    ).toBeInTheDocument();
  });

  it("says when the run is held, with its reason, in place of when it started", async () => {
    const reason = 'AgentWorkflow "java-ee-to-quarkus" is not Ready';
    stubAgentic(server, {
      planRuns: [
        runOf(
          CUSTOMERS_RUN,
          { id: 1, name: "Customer Management" },
          "Running",
          {
            heldReason: reason,
          }
        ),
      ],
    });
    renderPage(CUSTOMERS_RUN);
    expect(await screen.findByText(`On hold: ${reason}`)).toBeInTheDocument();
    expect(screen.getByText("Stage 2 of 2: Migrate")).toBeInTheDocument();
    expect(screen.queryByText(/^Started 2026-11-10/)).toBeNull();
  });

  describe("actions", () => {
    it("cancels the run once confirmed, and keeps it", async () => {
      const user = userEvent.setup();
      stubAgentic(server, { planRuns: threeRuns });
      const writes = recordAgenticWrites(server, "planRuns", {
        cancel: () => undefined,
      });
      const notifications = renderPage(CUSTOMERS_RUN);
      await user.click(await screen.findByRole("button", { name: "Actions" }));
      expect(screen.queryByRole("menuitem", { name: "Run again" })).toBeNull();
      await user.click(screen.getByRole("menuitem", { name: "Cancel run" }));
      const dialog = await screen.findByRole("dialog");
      expect(
        within(dialog).getByRole("heading", { name: /Cancel plan run\?/ })
      ).toBeInTheDocument();
      expect(dialog).toHaveTextContent("Commits already pushed stay.");
      // The dismiss button says what it keeps: it is no second "Cancel".
      expect(
        within(dialog).getByRole("button", { name: "Keep running" })
      ).toBeInTheDocument();
      await user.click(
        within(dialog).getByRole("button", { name: "Cancel run" })
      );
      await waitFor(() =>
        expect(notifications.pushNotification).toHaveBeenCalledWith(
          expect.objectContaining({
            title: "Cancel requested for 1 plan run",
            variant: "success",
          })
        )
      );
      expect(writes.cancel).toEqual([CUSTOMERS_RUN]);
      expect(writes.delete).toEqual([]);
      expect(probe.location().pathname).toBe(`/plan-runs/${CUSTOMERS_RUN}`);
      // Focus moves to the status line, and is still there once the
      // dialog is gone.
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(document.activeElement).toHaveTextContent(/^Action required/);
    });

    it("shows a canceled run as Canceled, its stage too, and lets it be deleted", async () => {
      const user = userEvent.setup();
      const canceledRun = "java-ee-to-quarkus-c4n5l";
      stubAgentic(server, {
        planRuns: [
          ...threeRuns,
          runOf(canceledRun, { id: 4, name: "Billing" }, "Canceled", {
            completedAt: "2026-11-10T10:30:00Z",
          }),
        ],
      });
      renderPage(canceledRun);
      await screen.findByRole("heading", {
        level: 1,
        name: `Plan run ${canceledRun}`,
      });
      const stages = within(screen.getByRole("grid", { name: "Stages" }));
      expect(
        within(stages.getAllByRole("row")[2]).getByText("Canceled")
      ).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "Actions" }));
      expect(screen.queryByRole("menuitem", { name: "Cancel run" })).toBeNull();
      expect(screen.getByRole("menuitem", { name: "Delete" })).toBeEnabled();
    });

    it("deletes the run once confirmed, then goes to the plan runs, where runs cannot be canceled", async () => {
      withCapabilities({ runCancel: false });
      const user = userEvent.setup();
      stubAgentic(server, { planRuns: threeRuns });
      const writes = recordAgenticWrites(server, "planRuns", {
        delete: () => undefined,
      });
      const notifications = renderPage(CUSTOMERS_RUN);
      await user.click(await screen.findByRole("button", { name: "Actions" }));
      expect(screen.queryByRole("menuitem", { name: "Cancel run" })).toBeNull();
      await user.click(screen.getByRole("menuitem", { name: "Delete" }));
      const dialog = await screen.findByRole("dialog");
      expect(
        within(dialog).getByRole("heading", { name: /Delete plan run\?/ })
      ).toBeInTheDocument();
      // Delete is the only way to stop a run here, and says that it does.
      expect(dialog).toHaveTextContent(
        "The run stops. Commits already pushed stay. This action cannot be undone."
      );
      await user.click(within(dialog).getByRole("button", { name: "Delete" }));
      await waitFor(() => expect(writes.delete).toEqual([CUSTOMERS_RUN]));
      expect(writes.cancel).toEqual([]);
      await waitFor(() => expect(probe.location().pathname).toBe("/plan-runs"));
      expect(notifications.pushNotification).toHaveBeenCalledWith(
        expect.objectContaining({ variant: "success" })
      );
      // Leaving reads nothing of the deleted run: the delete is its last
      // request.
      const runRequests = requests.filter((request) =>
        request.includes(CUSTOMERS_RUN)
      );
      expect(runRequests[runRequests.length - 1]).toMatch(/^DELETE /);
    });
  });

  describe("decisions", () => {
    it.each([
      ["Approve", "approve", "Migrate approved for Customer Management"],
      ["Reject", "reject", "Migrate rejected for Customer Management"],
    ] as const)(
      "%s decides for this run only",
      async (button, decision, toast) => {
        const user = userEvent.setup();
        stubAgentic(server, { planRuns: threeRuns });
        const writes = recordAgenticWrites(server, "planRuns", {
          decide: () => undefined,
        });
        const notifications = renderPage(CUSTOMERS_RUN);
        expect(
          await screen.findByRole("heading", {
            name: /Migrate needs approval$/,
          })
        ).toBeVisible();
        await user.click(screen.getByRole("button", { name: button }));
        await user.click(
          within(screen.getByRole("dialog")).getByRole("button", {
            name: button,
          })
        );
        await waitFor(() =>
          expect(writes.decide).toEqual([
            { name: CUSTOMERS_RUN, stageId: "migrate", decision },
          ])
        );
        await waitFor(() =>
          expect(notifications.pushNotification).toHaveBeenCalledWith({
            title: toast,
            variant: "success",
          })
        );
        expect(document.activeElement).toHaveTextContent(/^Action required/);
      }
    );

    it("reports the server's message when the decision fails", async () => {
      const user = userEvent.setup();
      stubAgentic(server, { planRuns: threeRuns });
      recordAgenticWrites(server, "planRuns", {
        decide: () => agenticError(409, "Already decided."),
      });
      const notifications = renderPage(CUSTOMERS_RUN);
      await user.click(await screen.findByRole("button", { name: "Approve" }));
      await user.click(
        within(screen.getByRole("dialog")).getByRole("button", {
          name: "Approve",
        })
      );
      await waitFor(() =>
        expect(notifications.pushNotification).toHaveBeenCalledWith(
          expect.objectContaining({
            title: "Already decided.",
            variant: "danger",
          })
        )
      );
      expect(notifications.pushNotification).not.toHaveBeenCalledWith(
        expect.objectContaining({ variant: "success" })
      );
    });

    it("offers no decision, Cancel run or Delete without the scopes for them", async () => {
      mockGrantedScopes.all = false;
      stubAgentic(server, { planRuns: threeRuns });
      renderPage(CUSTOMERS_RUN);
      expect(
        await screen.findByRole("heading", {
          name: /Migrate needs approval$/,
        })
      ).toBeVisible();
      expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
      expect(screen.queryByRole("button", { name: "Reject" })).toBeNull();
      expect(screen.queryByRole("button", { name: "Actions" })).toBeNull();
    });
  });

  it("says a failed run's stage failed, links its logs and offers to run it again", async () => {
    stubAgentic(server, { planRuns: threeRuns });
    renderPage(CLAIMS_RUN);
    expect(
      await screen.findByRole("heading", {
        name: "Danger alert: Prepare proposal failed",
      })
    ).toBeVisible();
    // The stage's own reason, not the run's.
    expect(
      await screen.findByText("Error: Unable to resolve dependency tree.")
    ).toBeVisible();
    expect(screen.getByRole("link", { name: "Review stage" })).toHaveAttribute(
      "href",
      `/plan-runs/${CLAIMS_RUN}/stages/prepare-proposal?tab=logs`
    );
    expect(screen.getByRole("button", { name: "Run again" })).toBeVisible();
    expect(
      within(screen.getByRole("grid", { name: "Stages" })).getByText("Not run")
    ).toBeInTheDocument();
    // Its start sent no target profile: it used none.
    expect(fact("Target profile")).toHaveTextContent(/^None$/);
  });

  it("disables Run again, with the reason in a tooltip, when the application cannot run", async () => {
    const user = userEvent.setup();
    stubAgentic(server, { planRuns: threeRuns });
    // Claims Processing has no source repository, so it cannot run.
    server.use(
      http.get("/hub/applications/2", () =>
        HttpResponse.json({ id: 2, name: "Claims Processing" })
      ),
      http.get("/hub/identities", () => HttpResponse.json([]))
    );
    renderPage(CLAIMS_RUN);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Run again" })).toHaveAttribute(
        "aria-disabled",
        "true"
      )
    );
    const runAgain = screen.getByRole("button", { name: "Run again" });
    await user.hover(runAgain);
    expect(await screen.findByText("No source repository")).toBeInTheDocument();
    await user.unhover(runAgain);
    await user.click(screen.getByRole("button", { name: "Actions" }));
    expect(screen.getByRole("menuitem", { name: "Run again" })).toHaveAttribute(
      "aria-disabled",
      "true"
    );
  });

  /** Claims Processing's view: its latest run, whose first stage failed. */
  const claimsView = (latestRun: string, branchUrl: string) => ({
    2: {
      configured: true,
      intervention: "none" as const,
      planRun: { id: latestRun, name: latestRun },
      runPhase: "Failed" as const,
      stages: [
        {
          stageName: "Prepare proposal",
          phase: "Failed" as const,
          summary: "Integration tests failed after the migration.",
        },
      ],
      result: {
        repositoryName: "claims-processing",
        targetBranch: "konveyor/agentic-migration",
        branchUrl,
        commits: [],
      },
    },
  });

  it.each([
    [
      "links the target branch to its Git host once the run has results",
      BRANCH_URL,
      [BRANCH_URL],
    ],
    [
      "names the target branch without a link when its address is not a web address",
      "javascript:alert(1)",
      [],
    ],
  ])("%s", async (_, branchUrl, links) => {
    stubAgentic(server, {
      planRuns: threeRuns,
      applicationMigrations: claimsView(CLAIMS_RUN, branchUrl),
    });
    renderPage(CLAIMS_RUN);
    // The application's answer is in: its summary shows.
    await screen.findByText("Integration tests failed after the migration.");
    expect(fact("Target branch")).toHaveTextContent(
      "konveyor/agentic-migration"
    );
    expect(
      within(fact("Target branch"))
        .queryAllByRole("link")
        .map((link) => link.getAttribute("href"))
    ).toEqual(links);
  });

  it("drops the branch link and the failure once the application has a newer run", async () => {
    let latestRun = CLAIMS_RUN;
    stubAgentic(server, {
      planRuns: threeRuns,
      applicationMigrations: () => claimsView(latestRun, BRANCH_URL),
    });
    renderPage(CLAIMS_RUN);
    const summary = "Integration tests failed after the migration.";
    await screen.findByText(summary);
    latestRun = "java-ee-to-quarkus-n3w5r";
    act(() => {
      window.dispatchEvent(new Event("focus"));
    });
    await waitFor(() => expect(screen.queryByText(summary)).toBeNull());
    expect(within(fact("Target branch")).queryByRole("link")).toBeNull();
  });

  it("keeps the run through a failed refresh, and says so", async () => {
    let isRefused = false;
    stubAgentic(server, {
      planRuns: () =>
        isRefused ? agenticError(403, "Not allowed.") : threeRuns,
    });
    renderPage(CUSTOMERS_RUN);
    await screen.findByRole("button", { name: "Actions" });
    isRefused = true;
    act(() => {
      window.dispatchEvent(new Event("focus"));
    });
    expect(
      await screen.findByRole("heading", { name: /could not be refreshed/ })
    ).toBeVisible();
    expect(screen.getByRole("button", { name: "Actions" })).toBeVisible();
  });

  describe("deleted elsewhere while open", () => {
    /** Opens the run's page; the function it gives deletes the run and has the page read it again. */
    const open = async (name: string) => {
      let isDeleted = false;
      stubAgentic(server, { planRuns: () => (isDeleted ? [] : threeRuns) });
      renderPage(name);
      await screen.findByRole("heading", {
        level: 1,
        name: `Plan run ${name}`,
      });
      return async () => {
        isDeleted = true;
        requests = [];
        act(() => {
          window.dispatchEvent(new Event("focus"));
        });
        await waitFor(() =>
          expect(requests.some((request) => request.endsWith(`/${name}`))).toBe(
            true
          )
        );
        await act(async () => {});
      };
    };
    const findNotFound = () =>
      screen.findByRole("heading", { name: "Plan run not found" });

    it("says not found, with no actions", async () => {
      const deleteElsewhere = await open(CUSTOMERS_RUN);
      await deleteElsewhere();
      expect(await findNotFound()).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Actions" })).toBeNull();
    });

    it("keeps the open run dialog until it closes", async () => {
      const user = userEvent.setup();
      const deleteElsewhere = await open(CLAIMS_RUN);
      await user.click(screen.getByRole("button", { name: "Run again" }));
      const dialog = await screen.findByRole("dialog");
      await deleteElsewhere();
      expect(dialog).toBeInTheDocument();
      await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
      expect(await findNotFound()).toBeInTheDocument();
    });
  });

  it("shows the Hub's answer when the run cannot be read, under the trail", async () => {
    const consoleError = jest
      .spyOn(console, "error")
      .mockImplementation(() => {});
    // 403: not retried.
    stubAgenticError(server, "planRuns", 403);
    renderPage(CUSTOMERS_RUN);
    expect(
      await screen.findByRole("button", { name: "Try again" })
    ).toBeInTheDocument();
    expect(screen.queryByText("Plan run not found")).toBeNull();
    expect(trailLinks()).toHaveLength(1);
    consoleError.mockRestore();
  });
});
