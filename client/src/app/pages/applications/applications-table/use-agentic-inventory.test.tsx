jest.unmock("react-router-dom");

import userEvent from "@testing-library/user-event";
import { AxiosError, AxiosHeaders } from "axios";
import { MemoryRouter } from "react-router-dom";

import {
  ApplicationMigrationDisplayStatus,
  ApplicationMigrationMap,
  ApplicationMigrationView,
} from "@app/agentic";
import { withCapabilities } from "@app/test-config/capabilities";
import { render, renderHook, screen } from "@app/test-config/test-utils";

import { DecoratedApplication } from "../useDecoratedApplications";

import { MIGRATION_COLUMN, useAgenticInventory } from "./use-agentic-inventory";

/*
 * What the inventory offers per capability: the Migration column, its
 * filters and the alerts above the toolbar. The actions are the table
 * test's subject.
 */

const mockState: {
  migrations: ApplicationMigrationMap;
  fetchError?: unknown;
  refetch: jest.Mock;
  /** The scopes the user lacks. */
  deniedScopes: string[];
  /** The application ids the migrations query was asked for. */
  requestedIds?: number[];
} = { migrations: {}, refetch: jest.fn(), deniedScopes: [] };

jest.mock("@app/Constants", () => ({
  ...jest.requireActual("@app/Constants"),
  isAgenticEnabled: true,
}));

jest.mock("@app/auth", () => ({
  ...jest.requireActual("@app/auth"),
  useHasSomeScopes: (scopes: string[]) =>
    scopes.some((scope) => !mockState.deniedScopes.includes(scope)),
}));

jest.mock("@app/queries/agentic", () => ({
  ...jest.requireActual("@app/queries/agentic"),
  useFetchApplicationMigrations: (applicationIds: number[]) => {
    mockState.requestedIds = applicationIds;
    return {
      migrations: mockState.migrations,
      isLoading: false,
      fetchError: mockState.fetchError ?? null,
      refetch: mockState.refetch,
    };
  },
}));

jest.mock(
  "@app/pages/agentic/components/run-migration-plan/run-migration-plan-launcher",
  () => ({
    useRunMigrationPlanLauncher: () => ({ open: jest.fn(), modal: null }),
  })
);

const awaiting: ApplicationMigrationView = {
  configured: true,
  intervention: "actionRequired",
  preflight: "blocked",
  runPhase: "Running",
  stages: [],
  planRunPlan: { id: "1", name: "Java EE to Quarkus" },
};

const applications = [
  { id: 1, name: "Customer Management" },
] as DecoratedApplication[];

const renderInventory = () =>
  renderHook(() =>
    useAgenticInventory({
      applications,
      linkTo: (pathname, search = "") => ({ to: `${pathname}${search}` }),
      linkCrumbs: [],
      onStarted: jest.fn(),
    })
  ).result.current;

const categoryKeys = (inventory: ReturnType<typeof renderInventory>) =>
  inventory.filterCategories.map(({ categoryKey }) => categoryKey);

const statusOptions = (inventory: ReturnType<typeof renderInventory>) => {
  const status = inventory.filterCategories.find(
    ({ categoryKey }) => categoryKey === MIGRATION_COLUMN
  );
  return status != null && "selectOptions" in status
    ? status.selectOptions.map(({ value }) => value)
    : [];
};

const ALL_STATUSES: ApplicationMigrationDisplayStatus[] = [
  "actionRequired",
  "failed",
  "running",
  "pending",
  "preflightBlocked",
  "reviewRequired",
  "preflightReady",
  "notConfigured",
  "succeeded",
];

describe("useAgenticInventory capabilities", () => {
  beforeEach(() => {
    mockState.migrations = { 1: awaiting };
  });

  it("offers both filters and every status with every capability on", () => {
    const inventory = renderInventory();
    expect(categoryKeys(inventory)).toEqual([
      MIGRATION_COLUMN,
      "migrationPlan",
    ]);
    expect(statusOptions(inventory)).toEqual(ALL_STATUSES);
  });

  it.each<[string, Parameters<typeof withCapabilities>[0], string[]]>([
    ["stageApproval", { stageApproval: false }, ["actionRequired"]],
    [
      "applicationMigrations",
      { applicationMigrations: false },
      ["reviewRequired"],
    ],
    // The server's aggregate still says when no target profile has a plan.
    ["targetProfilePlans", { targetProfilePlans: false }, []],
    [
      "applicationMigrations and targetProfilePlans",
      { applicationMigrations: false, targetProfilePlans: false },
      ["reviewRequired", "notConfigured"],
    ],
  ])(
    "offers no status the migrations cannot report without %s",
    (_case, capabilities, missing) => {
      withCapabilities(capabilities);
      expect(statusOptions(renderInventory())).toEqual(
        ALL_STATUSES.filter((status) => !missing.includes(status))
      );
    }
  );

  it("has no migration plan filter without target profile plans", () => {
    withCapabilities({ targetProfilePlans: false });
    expect(categoryKeys(renderInventory())).toEqual([MIGRATION_COLUMN]);
  });

  it("says how many applications need action only with stage approvals", () => {
    const alerts = (inventory: ReturnType<typeof renderInventory>) =>
      render(
        inventory.alerts({ filterValues: {}, setFilterValues: jest.fn() })
      );
    const { unmount } = alerts(renderInventory());
    expect(
      screen.getByRole("heading", {
        level: 2,
        name: /agentic\.execution\.needAction/,
      })
    ).toBeInTheDocument();
    unmount();

    withCapabilities({ stageApproval: false });
    alerts(renderInventory());
    expect(
      screen.queryByRole("heading", { name: /agentic\.execution\.needAction/ })
    ).toBeNull();
  });

  it("keeps the Migration column with every proposed capability off: the runs give it data", () => {
    withCapabilities({
      applicationMigrations: false,
      targetProfilePlans: false,
      stageApproval: false,
    });
    mockState.migrations = {
      1: { ...awaiting, intervention: "none", currentStage: "Migrate" },
    };
    const inventory = renderInventory();
    expect(inventory.isEnabled).toBe(true);
    render(<MemoryRouter>{inventory.cell(applications[0])}</MemoryRouter>);
    expect(
      screen.getByRole("link", { name: "agentic.runStatus.running" })
    ).toHaveAttribute("href", "/applications/1?tab=migration");
    expect(screen.getByText("agentic.execution.planStage")).toBeInTheDocument();
  });
});

describe("useAgenticInventory migration status alert", () => {
  beforeEach(() => {
    mockState.migrations = {};
    mockState.refetch = jest.fn();
  });
  afterEach(() => {
    mockState.fetchError = undefined;
  });

  it("says what the Hub answered and offers Try again when the statuses cannot be read", async () => {
    mockState.fetchError = new AxiosError(
      "Request failed with status code 500",
      AxiosError.ERR_BAD_RESPONSE,
      undefined,
      undefined,
      {
        status: 500,
        statusText: "",
        data: { error: "etcdserver: request timed out" },
        headers: {},
        config: { headers: new AxiosHeaders() },
      }
    );
    render(
      renderInventory().alerts({
        filterValues: {},
        setFilterValues: jest.fn(),
      })
    );
    expect(
      screen.getByRole("heading", {
        level: 2,
        name: /agentic\.execution\.statusUnavailable/,
      })
    ).toBeInTheDocument();
    expect(
      screen.getByText("etcdserver: request timed out")
    ).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "agentic.fetchError.tryAgain" })
    );
    expect(mockState.refetch).toHaveBeenCalledTimes(1);
  });
});

describe("useAgenticInventory without the plan runs read scope", () => {
  beforeEach(() => {
    mockState.migrations = { 1: awaiting };
    mockState.deniedScopes = ["agentic.workflowruns:get"];
  });
  afterEach(() => {
    mockState.deniedScopes = [];
    mockState.fetchError = undefined;
  });

  it("reads no migration status and offers no column, filter, alert or Run migration plan", () => {
    // What the Hub would answer the request the hook no longer makes.
    mockState.fetchError = new Error("403");
    const inventory = renderInventory();
    expect(mockState.requestedIds).toEqual([]);
    expect(inventory.isEnabled).toBe(false);
    expect(inventory.filterCategories).toEqual([]);
    expect(inventory.toolbarItems(applications)).toEqual([]);
    expect(
      inventory.rowActions(applications[0]).afterEdit?.filter(Boolean)
    ).toEqual([]);
    const { container } = render(
      inventory.alerts({ filterValues: {}, setFilterValues: jest.fn() })
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("reads the statuses with the scope", () => {
    mockState.deniedScopes = [];
    const inventory = renderInventory();
    expect(mockState.requestedIds).toEqual([1]);
    expect(inventory.isEnabled).toBe(true);
  });
});
