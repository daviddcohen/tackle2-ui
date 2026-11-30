import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import { rest } from "msw";
import {
  MemoryRouter,
  MemoryRouterProps,
  Route,
  Routes,
} from "react-router-dom";

import { DevPaths } from "@app/Paths";
import { MigrationPlan, Skill } from "@app/agentic";
import { Archetype } from "@app/api/models";
import { NotificationsContext } from "@app/components/NotificationsContext";
import {
  type AgenticFixtures,
  stubAgentic,
} from "@app/test-config/agentic-stubs";
import {
  createMockNotifications,
  render,
  screen,
  within,
} from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import TargetProfilesPage from "../target-profiles-page";

/**
 * Shared set-up of the target profiles page suites. Each suite keeps its own
 * `jest.mock` calls (they are hoisted per file) and reads the mutable state
 * below lazily (in a function body), because the factories run while this
 * module is still loading. Capabilities are switched off per test with
 * `withCapabilities()`; every test starts with them all on.
 *
 * ```ts
 * jest.mock("@app/auth", () => ({
 *   ...jest.requireActual("@app/auth"),
 *   useHasSomeScopes: (scopes: string[]) => mockUseHasSomeScopes(scopes),
 * }));
 * beforeEach(resetMockState);
 * ```
 */
// `denied` withholds single scope groups, such as archetypesWriteScopes.
export const mockGrantedScopes: { all: boolean; denied: readonly string[][] } =
  {
    all: true,
    denied: [],
  };

export const mockUseHasSomeScopes = (scopes: string[]) =>
  mockGrantedScopes.all && !mockGrantedScopes.denied.includes(scopes);

export const resetMockState = () => {
  mockGrantedScopes.all = true;
  mockGrantedScopes.denied = [];
};

export const archetype: Archetype = {
  id: 1,
  name: "Java EE Application",
  description: "",
  comments: "",
  tags: [],
  criteria: [],
  profiles: [
    {
      id: 11,
      name: "Quarkus 3.x",
      generators: [{ id: 2, name: "OpenShift manifests" }],
      analysisProfile: { id: 1, name: "Java EE to Quarkus" },
    },
    { id: 12, name: "OpenShift lift and shift", generators: [] },
  ],
};

export const plans: MigrationPlan[] = [
  {
    id: "1",
    name: "Java EE to Quarkus",
    description: "",
    stages: [],
    migrationPaths: [
      {
        archetype: { id: 1, name: "Java EE Application" },
        targetProfile: { id: 11, name: "Quarkus 3.x" },
      },
    ],
  },
];

export const skill = (
  id: string,
  name: string,
  profileId: number,
  loadPolicy?: Skill["loadPolicy"]
): Skill => ({
  id,
  name,
  description: "",
  sourceType: "inline",
  loadPolicy,
  associations: [
    { scope: "targetProfile", resource: { id: profileId, name: "" } },
  ],
});

export const skills = [
  skill("3", "Jakarta EE namespace migration", 11),
  skill("4", "Quarkus best practices", 11, "rule"),
  skill("5", "Containerization standards", 12),
];

type InitialEntry = NonNullable<MemoryRouterProps["initialEntries"]>[number];

export type Resolver = Parameters<typeof rest.get>[1];

/**
 * Serves the archetype from the Hub and the plans and skills through the
 * agentic stubs: a list, an `agenticError()`, or a function per request.
 */
export const serve = ({
  archetypeResolver = (_req, res, ctx) => res(ctx.json(archetype)),
  planList = plans,
  skillList = skills,
}: {
  archetypeResolver?: Resolver;
  planList?: AgenticFixtures["plans"];
  skillList?: AgenticFixtures["skills"];
} = {}) => {
  server.use(rest.get("/hub/archetypes/:id", archetypeResolver));
  stubAgentic(server, { plans: planList, skills: skillList });
};

/**
 * Renders the page at `entry`. A `queryClient` replaces the test render's
 * own one, for a case that refetches or needs other retry defaults.
 */
export const renderPage = (
  entry: InitialEntry = "/archetypes/1/target-profiles",
  notifications = createMockNotifications(),
  queryClient?: QueryClient
) => {
  const page = (
    <NotificationsContext.Provider value={notifications}>
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route
            path={DevPaths.archetypeTargetProfiles}
            element={<TargetProfilesPage />}
          />
        </Routes>
      </MemoryRouter>
    </NotificationsContext.Provider>
  );
  return render(
    queryClient ? (
      <QueryClientProvider client={queryClient}>{page}</QueryClientProvider>
    ) : (
      page
    )
  );
};

export const row = async (name: string) =>
  (await screen.findByRole("cell", { name })).closest("tr") as HTMLElement;

export const kebab = async (profile: string) =>
  within(await row(profile)).getByRole("button", { name: "Kebab toggle" });

/** Opens the row's kebab and returns the menu items. */
export const openKebab = async (profile: string) => {
  await userEvent.click(await kebab(profile));
  return screen.findAllByRole("menuitem");
};

export const openRowAction = async (profile: string, action: string) => {
  await userEvent.click(await kebab(profile));
  await userEvent.click(await screen.findByRole("menuitem", { name: action }));
  return screen.findByRole("dialog");
};
