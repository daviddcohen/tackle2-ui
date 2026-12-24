import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw/http";
import { BrowserRouter } from "react-router";

import { PlanRun } from "@app/agentic";
import { Archetype } from "@app/api/models";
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
import {
  act,
  createMockNotifications,
  planRunLinkName,
  render,
  screen,
  waitFor,
  within,
} from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import PlanRunsPage from "./plan-runs";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);
// setupTests stubs useLocation; the list's URL state needs the real one.
jest.mock("react-router", () => jest.requireActual("react-router"));

const mockGrantedScopes = { all: true };
jest.mock("@app/auth", () => ({
  ...jest.requireActual("@app/auth"),
  useHasSomeScopes: () => mockGrantedScopes.all,
}));

const CUSTOMERS = { id: 1, name: "Customer Management" };
const ORDERS = { id: 2, name: "Order Service" };
const QUARKUS = {
  id: "spring-boot-to-quarkus",
  name: "Spring Boot to Quarkus",
};
const JAVA_EE = { id: "java-ee-to-quarkus", name: "Java EE to Quarkus" };

/** A plan run named `name`: Spring Boot to Quarkus, Running on Customer Management unless given. */
const run = (name: string, overrides: Partial<PlanRun> = {}): PlanRun => ({
  name,
  plan: QUARKUS,
  application: CUSTOMERS,
  status: "Running",
  targetBranch: "konveyor/migration-1765188000",
  createdAt: "2026-12-08T10:05:00Z",
  startedAt: "2026-12-08T10:06:00Z",
  stageRuns: [],
  ...overrides,
});

/** A run that waits for approval of its Migrate stage, after Analyze. */
const waitingRun = (name: string, overrides: Partial<PlanRun> = {}) =>
  run(name, {
    status: "AwaitingApproval",
    stageRuns: [
      {
        stageId: "analyze",
        name: "Analyze",
        agent: { id: "1", name: "Code Analyzer" },
        instructions: "",
        requiresApproval: false,
        order: 1,
        status: "Succeeded",
      },
      {
        stageId: "migrate",
        name: "Migrate",
        agent: { id: "2", name: "Code Migrator" },
        instructions: "",
        requiresApproval: true,
        order: 2,
        status: "AwaitingApproval",
      },
    ],
    ...overrides,
  });

const useRuns = (runs: PlanRun[]) => stubAgentic(server, { planRuns: runs });

const PARTNERS = { id: 7, name: "Partner Portal" };
const PREVIEWS = { id: 19, name: "Document Preview Service" };

// The Hub computes membership: Partner Portal is in two archetypes,
// Document Preview Service in none.
const archetypes: Partial<Archetype>[] = [
  { id: 2, name: "Spring Boot Application", applications: [ORDERS] },
  {
    id: 1,
    name: "Java EE Application",
    applications: [CUSTOMERS, PARTNERS],
  },
  { id: 3, name: "Legacy Java Application", applications: [PARTNERS] },
  { id: 5, name: "Node.js Service", applications: [] },
];

const useArchetypes = () =>
  server.use(http.get("/hub/archetypes", () => HttpResponse.json(archetypes)));

const renderPage = (path = "/plan-runs", state?: unknown) => {
  // The table's URL state writes from the document's location, so the test
  // routes on it (React Router keeps a navigation's state in `usr`).
  window.history.replaceState(
    state != null ? { usr: state, key: "landing", idx: 0 } : null,
    "",
    path
  );
  const notifications = createMockNotifications();
  render(
    <NotificationsContext.Provider value={notifications}>
      <BrowserRouter>
        <PlanRunsPage />
      </BrowserRouter>
    </NotificationsContext.Provider>
  );
  return notifications;
};

const table = () => screen.getByRole("grid", { name: "Plan runs" });

/** The run names in the table, in row order. */
const rowNames = () =>
  within(table())
    .getAllByRole("row")
    .slice(1)
    // The run's own link comes first, before its application and plan.
    .map((row) => within(row).getAllByRole("link")[0].textContent);

/** Opens the filter category menu and picks `category`. */
const pickFilter = async (category: string) => {
  await userEvent.click(
    screen.getAllByRole("button", { name: "Name", expanded: false })[0]
  );
  await userEvent.click(screen.getByRole("menuitem", { name: category }));
};

/** The options of the open filter, in order. */
const openOptions = async () => {
  await userEvent.click(
    screen.getByRole("combobox", { name: "Type to filter" })
  );
  return screen.getAllByRole("menuitem");
};

const openActions = () =>
  userEvent.click(screen.getByRole("button", { name: "Plan run actions" }));

/** Renders the list, selects every run and opens the toolbar's menu. */
const openActionsForAll = async (firstRun: string) => {
  const notifications = renderPage();
  await screen.findByRole("link", { name: planRunLinkName(firstRun) });
  for (const checkbox of within(table()).getAllByRole("checkbox")) {
    await userEvent.click(checkbox);
  }
  await openActions();
  return notifications;
};

const chooseAction = async (item: string) => {
  await userEvent.click(screen.getByRole("menuitem", { name: item }));
  return screen.findByRole("dialog");
};

const press = (dialog: HTMLElement, name: string) =>
  userEvent.click(within(dialog).getByRole("button", { name }));

beforeEach(() => {
  mockGrantedScopes.all = true;
  useArchetypes();
});

describe("PlanRunsPage", () => {
  it("links each run by its name, its application and plan to their pages", async () => {
    useRuns([
      run("spring-boot-to-quarkus-x7k2p"),
      // Started outside this UI, with no application label.
      run("spring-boot-to-quarkus-b9m4q", { application: undefined }),
    ]);
    renderPage();
    expect(
      await screen.findByRole("link", {
        name: planRunLinkName("spring-boot-to-quarkus-x7k2p"),
      })
    ).toHaveAttribute("href", "/plan-runs/spring-boot-to-quarkus-x7k2p");
    expect(
      within(table())
        .getAllByRole("columnheader")
        .map((header) => header.textContent?.trim())
        .filter(Boolean)
    ).toEqual([
      // The select column's header, named for screen readers.
      "Row select",
      "Name",
      "Application",
      "Migration plan",
      "Status",
      "Started",
      "Duration",
    ]);
    // Started at the same time, so by application: the run that names none first.
    const [, unnamed, named] = within(table()).getAllByRole("row");
    expect(
      within(named)
        .getAllByRole("link")
        .slice(1)
        .map((link) => [link.textContent, link.getAttribute("href")])
    ).toEqual([
      ["Customer Management", "/applications/1"],
      ["Spring Boot to Quarkus", "/migration-plans/spring-boot-to-quarkus"],
    ]);
    expect(unnamed).toHaveTextContent("None");
    expect(
      within(unnamed).queryByRole("link", { name: "None" })
    ).not.toBeInTheDocument();
  });

  it("lists the newest first, and sorts a run that has not started by its creation time", async () => {
    useRuns([
      run("spring-boot-to-quarkus-early", {
        startedAt: "2026-12-08T09:00:00Z",
      }),
      run("spring-boot-to-quarkus-pending", {
        status: "Pending",
        startedAt: undefined,
        createdAt: "2026-12-08T13:00:00Z",
      }),
      run("spring-boot-to-quarkus-late", {
        startedAt: "2026-12-08T12:00:00Z",
      }),
    ]);
    renderPage();
    await waitFor(() =>
      expect(rowNames()).toEqual([
        "spring-boot-to-quarkus-pending",
        "spring-boot-to-quarkus-late",
        "spring-boot-to-quarkus-early",
      ])
    );
    // The Started cell says it; Duration stays empty.
    const [, pending] = within(table()).getAllByRole("row");
    expect(within(pending).getAllByText("Not started")).toHaveLength(1);
  });

  it("gives a failed run's reason on demand from its status, a cancelled turn in words", async () => {
    useRuns([
      run("spring-boot-to-quarkus-x7k2p", {
        status: "Failed",
        completedAt: "2026-12-08T10:16:00Z",
        failureReason: 'Stage "act" did not succeed: cancelled',
      }),
    ]);
    renderPage();
    const link = await screen.findByRole("link", {
      name: planRunLinkName("spring-boot-to-quarkus-x7k2p"),
    });
    const row = link.closest("tr") as HTMLElement;
    // Without its stages the run gives the Hub's sentence, with the
    // cancelled turn in words: not in the row, but in the status's popover.
    expect(row).not.toHaveTextContent(/did not succeed|turn was canceled/);
    await userEvent.click(within(row).getByRole("button", { name: "Failed" }));
    expect(await screen.findByRole("dialog")).toHaveTextContent(
      `Stage "act" did not succeed: The agent's turn was canceled.`
    );
  });

  it("says which runs wait to start or are on hold, each with its reason on demand", async () => {
    useRuns([
      run("spring-boot-to-quarkus-x7k2p", {
        status: "Pending",
        startedAt: undefined,
        waitingReason: "The plan is not Ready",
      }),
      run("spring-boot-to-quarkus-b9m4q", {
        heldReason: "The agent is not Ready",
      }),
    ]);
    renderPage();
    await userEvent.click(
      await screen.findByRole("button", { name: "Waiting to start" })
    );
    expect(await screen.findByText("The plan is not Ready")).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "On hold" }));
    expect(await screen.findByText("The agent is not Ready")).toBeVisible();
  });

  it("deletes the selected runs and names each failure with its application, where runs cannot be canceled", async () => {
    withCapabilities({ runCancel: false });
    useRuns([
      run("spring-boot-to-quarkus-x7k2p", { status: "Succeeded" }),
      run("spring-boot-to-quarkus-b9m4q", { application: ORDERS }),
    ]);
    const writes = recordAgenticWrites(server, "planRuns", {
      delete: (name) =>
        name === "spring-boot-to-quarkus-b9m4q"
          ? agenticError(500, "store unavailable")
          : undefined,
    });
    const notifications = await openActionsForAll(
      "spring-boot-to-quarkus-x7k2p"
    );
    const dialog = await chooseAction("Delete");
    expect(dialog).toHaveTextContent("Delete 2 plan runs?");
    // One of them is still running.
    expect(dialog).toHaveTextContent(
      "Runs that have not ended stop. Commits already pushed stay. This action cannot be undone."
    );
    await press(dialog, "Delete");
    await waitFor(() =>
      expect(notifications.pushNotification).toHaveBeenCalledWith({
        title: "1 plan run deleted",
        variant: "warning",
        message:
          "Not deleted: Order Service (spring-boot-to-quarkus-b9m4q): store unavailable.",
      })
    );
    expect([...writes.delete].sort()).toEqual([
      "spring-boot-to-quarkus-b9m4q",
      "spring-boot-to-quarkus-x7k2p",
    ]);
  });

  it("cancels the selected runs that have not ended, and keeps the ended ones as they are", async () => {
    useRuns([
      run("spring-boot-to-quarkus-x7k2p", { status: "Succeeded" }),
      run("spring-boot-to-quarkus-b9m4q", { application: ORDERS }),
      run("spring-boot-to-quarkus-c3d5f", {
        status: "Pending",
        application: { id: 3, name: "Claims Processing" },
      }),
    ]);
    const writes = recordAgenticWrites(server, "planRuns", {
      cancel: (name) =>
        name === "spring-boot-to-quarkus-c3d5f"
          ? agenticError(500, "store unavailable")
          : undefined,
    });
    const notifications = await openActionsForAll(
      "spring-boot-to-quarkus-x7k2p"
    );
    const dialog = await chooseAction("Cancel run");
    // The title counts the runs it cancels; the ended one stays as it is.
    expect(dialog).toHaveTextContent("Cancel 2 plan runs?");
    expect(dialog).toHaveTextContent("Commits already pushed stay.");
    // The dismiss button says what it keeps: it is no second "Cancel".
    expect(
      within(dialog).getByRole("button", { name: "Keep running" })
    ).toBeInTheDocument();
    await press(dialog, "Cancel runs");
    await waitFor(() =>
      expect(notifications.pushNotification).toHaveBeenCalledWith({
        title: "Cancel requested for 1 plan run",
        variant: "warning",
        message:
          "Not canceled: Claims Processing (spring-boot-to-quarkus-c3d5f): store unavailable.",
      })
    );
    expect([...writes.cancel].sort()).toEqual([
      "spring-boot-to-quarkus-b9m4q",
      "spring-boot-to-quarkus-c3d5f",
    ]);
  });

  it("sends a bulk action once, and says when every run was refused", async () => {
    useRuns([run("spring-boot-to-quarkus-x7k2p")]);
    let answer = () => {};
    const writes = recordAgenticWrites(server, "planRuns", {
      cancel: () =>
        new Promise((resolve) => {
          answer = () => resolve(agenticError(500, "store unavailable"));
        }),
    });
    const notifications = await openActionsForAll(
      "spring-boot-to-quarkus-x7k2p"
    );
    const dialog = await chooseAction("Cancel run");
    await press(dialog, "Cancel run");
    await waitFor(() => expect(writes.cancel).toHaveLength(1));
    expect(
      within(dialog).getByRole("button", { name: "Cancel run" })
    ).toBeDisabled();
    answer();
    await waitFor(() =>
      expect(notifications.pushNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "No plan run was canceled",
          variant: "danger",
        })
      )
    );
  });

  it("deletes only the selected runs that have ended, counting them in the title, and takes them off the list", async () => {
    let listed = [
      run("spring-boot-to-quarkus-x7k2p", { status: "Canceled" }),
      run("spring-boot-to-quarkus-b9m4q", { application: ORDERS }),
    ];
    stubAgentic(server, { planRuns: () => listed });
    const writes = recordAgenticWrites(server, "planRuns", {
      delete: (deleted) => {
        listed = listed.filter(({ name }) => name !== deleted);
      },
    });
    const notifications = await openActionsForAll(
      "spring-boot-to-quarkus-x7k2p"
    );
    const dialog = await chooseAction("Delete");
    expect(dialog).toHaveTextContent("Delete plan run?");
    expect(dialog).toHaveTextContent(
      "Commits already pushed stay. This action cannot be undone."
    );
    await press(dialog, "Delete");
    await waitFor(() =>
      expect(notifications.pushNotification).toHaveBeenCalledWith(
        expect.objectContaining({ title: "1 plan run deleted" })
      )
    );
    expect(writes.delete).toEqual(["spring-boot-to-quarkus-x7k2p"]);
    await waitFor(() =>
      expect(rowNames()).toEqual(["spring-boot-to-quarkus-b9m4q"])
    );
  });

  it("shows canceled runs, saying where each stopped", async () => {
    useRuns([
      run("spring-boot-to-quarkus-x7k2p", {
        status: "Canceled",
        completedAt: "2026-12-08T10:30:00Z",
        stageRuns: [
          {
            stageId: "migrate",
            name: "Migrate",
            agent: { id: "1", name: "Code Migrator" },
            instructions: "",
            requiresApproval: false,
            order: 1,
            status: "Canceled",
          },
        ],
      }),
      run("spring-boot-to-quarkus-b9m4q", { application: ORDERS }),
    ]);
    renderPage();
    await screen.findByRole("link", {
      name: planRunLinkName("spring-boot-to-quarkus-x7k2p"),
    });
    expect(rowNames()).toHaveLength(2);
    expect(table()).toHaveTextContent("Stopped at Migrate");
  });

  it("offers only Run again and Delete, and reads no proposed route, with every capability off", async () => {
    withoutCapabilities();
    const paths = new Set<string>();
    const record = ({ request }: { request: Request }) =>
      paths.add(new URL(request.url).pathname);
    server.events.on("request:start", record);
    try {
      useRuns([
        run("spring-boot-to-quarkus-x7k2p", { status: "Failed" }),
        run("spring-boot-to-quarkus-b9m4q", { application: ORDERS }),
      ]);
      renderPage();
      await screen.findByRole("link", {
        name: planRunLinkName("spring-boot-to-quarkus-x7k2p"),
      });
      expect(rowNames()).toHaveLength(2);
      await openActions();
      expect(
        screen.getAllByRole("menuitem").map((item) => item.textContent)
      ).toEqual([expect.stringMatching(/^Run again/), "Delete"]);
    } finally {
      server.events.removeListener("request:start", record);
    }
    // The Archetype filter reads the archetypes.
    expect([...paths].sort()).toEqual([
      "/hub/agentic/agents",
      "/hub/agentic/workflowruns",
      "/hub/agentic/workflows",
      "/hub/applications",
      "/hub/archetypes",
    ]);
  });

  it("points an empty list to the application inventory", async () => {
    useRuns([]);
    renderPage();
    expect(await screen.findByText("No plan runs yet")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Go to application inventory" })
    ).toHaveAttribute("href", "/applications");
  });

  it("shows a run started elsewhere while no run is active", async () => {
    jest.useFakeTimers();
    useRuns([]);
    renderPage();
    // Fake timers pass the default wait of 1 s before a busy machine answers.
    const patient = { timeout: 3000 };
    await screen.findByText("No plan runs yet", undefined, patient);
    useRuns([run("spring-boot-to-quarkus-x7k2p", { status: "Succeeded" })]);
    await act(() => jest.advanceTimersByTimeAsync(31_000));
    expect(
      await screen.findByRole(
        "link",
        { name: planRunLinkName("spring-boot-to-quarkus-x7k2p") },
        patient
      )
    ).toBeInTheDocument();
    jest.useRealTimers();
  });

  it("says that the runs could not be read, never that there are none", async () => {
    const consoleError = jest
      .spyOn(console, "error")
      .mockImplementation(() => {});
    // 403: not retried.
    stubAgenticError(server, "planRuns", 403);
    renderPage();
    expect(
      await screen.findByRole("button", { name: "Try again" })
    ).toBeInTheDocument();
    expect(screen.queryByText("No plan runs yet")).toBeNull();
    consoleError.mockRestore();
  });
});

describe("PlanRunsPage Approve and Reject", () => {
  const WAITING = [
    waitingRun("spring-boot-to-quarkus-x7k2p"),
    waitingRun("spring-boot-to-quarkus-b9m4q", { application: ORDERS }),
  ];

  const byRunName = (a: { name: string }, b: { name: string }) =>
    a.name.localeCompare(b.name);

  it.each([
    {
      action: "Approve",
      asks: "Approve 2 plan runs?",
      decision: "approve",
      done: "2 plan runs approved",
    },
    {
      action: "Reject",
      asks: "Reject and fail 2 plan runs?",
      decision: "reject",
      done: "2 plan runs rejected",
    },
  ])(
    "$action asks, then decides the selected runs that wait, at their stage",
    async ({ action, asks, decision, done }) => {
      useRuns([
        ...WAITING,
        run("spring-boot-to-quarkus-c3d5f"),
        run("spring-boot-to-quarkus-e6g8h", { status: "Succeeded" }),
      ]);
      const writes = recordAgenticWrites(server, "planRuns", {
        decide: () => undefined,
      });
      const notifications = await openActionsForAll(WAITING[0].name);
      const dialog = await chooseAction(action);
      expect(dialog).toHaveTextContent(asks);
      expect(writes.decide).toEqual([]);
      await press(dialog, action);
      await waitFor(() =>
        expect(notifications.pushNotification).toHaveBeenCalledWith({
          title: done,
          variant: "success",
          message: undefined,
        })
      );
      expect([...writes.decide].sort(byRunName)).toEqual([
        {
          name: "spring-boot-to-quarkus-b9m4q",
          stageId: "migrate",
          decision,
        },
        {
          name: "spring-boot-to-quarkus-x7k2p",
          stageId: "migrate",
          decision,
        },
      ]);
    }
  );

  it("names the run the Hub refused and keeps the selection, so trying again sends that run only", async () => {
    useRuns(WAITING);
    let isRefusing = true;
    const writes = recordAgenticWrites(server, "planRuns", {
      decide: ({ name }) => {
        if (isRefusing && name === "spring-boot-to-quarkus-b9m4q") {
          return agenticError(500, "store unavailable");
        }
        // As the Hub would: the approved run goes on, the other still waits.
        stubAgentic(server, {
          planRuns: [run("spring-boot-to-quarkus-x7k2p"), WAITING[1]],
        });
        return undefined;
      },
    });
    const notifications = await openActionsForAll(WAITING[0].name);
    await press(await chooseAction("Approve"), "Approve");
    await waitFor(() =>
      expect(notifications.pushNotification).toHaveBeenCalledWith({
        title: "1 plan run approved",
        variant: "warning",
        message:
          "Not approved: Order Service (spring-boot-to-quarkus-b9m4q): store unavailable.",
      })
    );
    // The list was read again: one run goes on. Both stay selected.
    await waitFor(() =>
      expect(within(table()).getAllByText("Action required")).toHaveLength(1)
    );
    for (const checkbox of within(table()).getAllByRole("checkbox")) {
      expect(checkbox).toBeChecked();
    }

    isRefusing = false;
    const sentBefore = writes.decide.length;
    await openActions();
    const retry = await chooseAction("Approve");
    expect(retry).toHaveTextContent("Approve plan run?");
    await press(retry, "Approve");
    await waitFor(() =>
      expect(writes.decide.slice(sentBefore).map(({ name }) => name)).toEqual([
        "spring-boot-to-quarkus-b9m4q",
      ])
    );
  });

  it("lets a read-only role select no run and take no action", async () => {
    mockGrantedScopes.all = false;
    useRuns(WAITING);
    renderPage();
    await screen.findByRole("link", { name: planRunLinkName(WAITING[0].name) });
    expect(within(table()).getAllByText("Action required")).toHaveLength(2);
    expect(within(table()).queryByRole("checkbox")).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Plan run actions" })
    ).toBeNull();
  });
});

describe("PlanRunsPage filters", () => {
  const runs = [
    run("spring-boot-to-quarkus-x7k2p"),
    run("spring-boot-to-quarkus-b9m4q", { application: ORDERS }),
    run("java-ee-to-quarkus-q2w8z", { plan: JAVA_EE, application: PARTNERS }),
    run("spring-boot-to-quarkus-d4f6h", { application: PREVIEWS }),
  ];

  it("filters by archetype: the runs of its applications, one in two archetypes under both", async () => {
    useRuns(runs);
    renderPage();
    await screen.findByRole("link", {
      name: planRunLinkName("spring-boot-to-quarkus-d4f6h"),
    });
    await pickFilter("Archetype");
    expect(
      screen.getByPlaceholderText("Filter by archetype")
    ).toBeInTheDocument();
    // Only archetypes some run's application belongs to, by name.
    let options = await openOptions();
    expect(options.map((option) => option.textContent?.trim())).toEqual([
      "Java EE Application",
      "Legacy Java Application",
      "Spring Boot Application",
    ]);
    await userEvent.click(within(options[0]).getByRole("checkbox"));
    await waitFor(() =>
      expect(rowNames()).toEqual([
        "spring-boot-to-quarkus-x7k2p",
        "java-ee-to-quarkus-q2w8z",
      ])
    );

    // Partner Portal is in Legacy Java Application too.
    options = screen.getAllByRole("menuitem");
    await userEvent.click(within(options[0]).getByRole("checkbox"));
    await userEvent.click(within(options[1]).getByRole("checkbox"));
    await waitFor(() =>
      expect(rowNames()).toEqual(["java-ee-to-quarkus-q2w8z"])
    );
  });

  it("filters by status", async () => {
    useRuns([...runs, waitingRun("spring-boot-to-quarkus-e6g8h")]);
    renderPage();
    await waitFor(() => expect(rowNames()).toHaveLength(5));
    await pickFilter("Status");
    await openOptions();
    await userEvent.click(
      within(
        screen.getByRole("menuitem", { name: "Action required" })
      ).getByRole("checkbox")
    );
    await waitFor(() =>
      expect(rowNames()).toEqual(["spring-boot-to-quarkus-e6g8h"])
    );
  });

  it("deletes only runs the filter shows, not those selected before it hid them", async () => {
    useRuns(runs.map((ended) => ({ ...ended, status: "Canceled" })));
    const writes = recordAgenticWrites(server, "planRuns", {
      delete: () => undefined,
    });
    await openActionsForAll("spring-boot-to-quarkus-d4f6h");
    await pickFilter("Archetype");
    const [javaEe] = await openOptions();
    await userEvent.click(within(javaEe).getByRole("checkbox"));
    const shown = ["spring-boot-to-quarkus-x7k2p", "java-ee-to-quarkus-q2w8z"];
    await waitFor(() => expect(rowNames()).toEqual(shown));
    // The filter cleared the selection.
    for (const checkbox of within(table()).getAllByRole("checkbox")) {
      expect(checkbox).not.toBeChecked();
      await userEvent.click(checkbox);
    }
    await openActions();
    const dialog = await chooseAction("Delete");
    expect(dialog).toHaveTextContent("Delete 2 plan runs?");
    await press(dialog, "Delete");
    await waitFor(() =>
      expect([...writes.delete].sort()).toEqual([...shown].sort())
    );
  });

  it("still lists the runs when the archetypes cannot be read", async () => {
    server.use(
      http.get("/hub/archetypes", () => new HttpResponse(null, { status: 500 }))
    );
    useRuns(runs);
    renderPage();
    await waitFor(() => expect(rowNames()).toHaveLength(4));
  });
});
