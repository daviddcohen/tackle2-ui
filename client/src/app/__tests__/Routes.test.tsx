import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

import type { AuthState } from "@app/auth";
import { AuthStateContext } from "@app/auth/AuthProvider";

import { Paths } from "../Paths";
import { AppRoutes } from "../Routes";

jest.mock("@app/Constants", () => ({
  ...jest.requireActual("@app/Constants"),
  isAgenticEnabled: true,
}));
// Stand-ins for the lazy pages these tests land on.
jest.mock("@app/pages/applications", () => ({
  __esModule: true,
  default: function ApplicationsStandIn() {
    const [searchParams] = jest
      .requireActual<typeof import("react-router-dom")>("react-router-dom")
      .useSearchParams();
    return (
      <>
        <span>Application inventory page</span>
        <span data-testid="search">{searchParams.toString()}</span>
      </>
    );
  },
}));
jest.mock("@app/pages/agentic/agents/agents", () => ({
  __esModule: true,
  default: () => "Agents page",
}));
jest.mock("@app/pages/agentic/skills/skill-detail/skill-detail", () => ({
  __esModule: true,
  default: function SkillDetailStandIn() {
    const { skillId } = jest
      .requireActual<typeof import("react-router-dom")>("react-router-dom")
      .useParams();
    return <span>Skill page {skillId}</span>;
  },
}));

const authWithScopes = (scopes: string[]): AuthState => ({
  isLoaded: true,
  isAuthenticated: true,
  username: "test-user",
  scopes: new Set(scopes),
  allScopesGranted: false,
  signIn: jest.fn(),
  signOut: jest.fn(),
  ToolbarContent: null,
});

const renderAt = (path: string, scopes: string[]) =>
  render(
    <AuthStateContext.Provider value={authWithScopes(scopes)}>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>
    </AuthStateContext.Provider>
  );

describe("agentic route scopes", () => {
  it("opens an agentic page for a viewer with agentic read scopes", async () => {
    renderAt(Paths.agents, ["applications:get", "agentic.agents:get"]);
    expect(await screen.findByText("Agents page")).toBeInTheDocument();
  });

  it("sends a viewer without agentic read scopes to the inventory", async () => {
    renderAt(Paths.agents, ["applications:get"]);
    expect(
      await screen.findByText("Application inventory page")
    ).toBeInTheDocument();
    expect(screen.queryByText("Agents page")).not.toBeInTheDocument();
  });

  it("opens the page of a skill whose id is collections", async () => {
    renderAt("/skills/collections", ["applications:get", "agentic.skills:get"]);
    expect(
      await screen.findByText("Skill page collections")
    ).toBeInTheDocument();
  });

  it("sends an unknown path to the inventory without its query string", async () => {
    renderAt("/no-such-page?keep=1", ["applications:get"]);
    expect(
      await screen.findByText("Application inventory page")
    ).toBeInTheDocument();
    expect(screen.getByTestId("search")).toBeEmptyDOMElement();
  });
});

/**
 * The route tables as a fresh module load sees them with `MOCK` set to
 * `mock`, in a development bundle (where the mock runs) unless `nodeEnv`
 * says otherwise.
 */
const loadRoutesWithMock = (mock: string, nodeEnv = "development") => {
  let routes: typeof import("../Routes") | undefined;
  const previousNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = nodeEnv;
  try {
    jest.isolateModules(() => {
      jest.doMock("@app/env", () => ({
        ENV: { MOCK: mock, AGENTIC_ENABLED: "true" },
      }));
      routes = jest.requireActual<typeof import("../Routes")>("../Routes");
    });
  } finally {
    process.env.NODE_ENV = previousNodeEnv;
    jest.dontMock("@app/env");
  }
  if (routes == null) throw new Error("routes not loaded");
  return routes;
};

describe("Providers route", () => {
  it("is registered when the backend serves providers (the mock)", () => {
    const { agenticAdministrationRoutes } = loadRoutesWithMock("stub");
    expect(agenticAdministrationRoutes.map(({ path }) => path)).toEqual([
      Paths.providers,
      Paths.models,
    ]);
  });

  it("is not registered against a Hub without providers", () => {
    const { agenticAdministrationRoutes } = loadRoutesWithMock("off");
    expect(agenticAdministrationRoutes.map(({ path }) => path)).toEqual([
      Paths.models,
    ]);
  });

  it("is not registered by MOCK in a production bundle", () => {
    const { agenticAdministrationRoutes } = loadRoutesWithMock(
      "stub",
      "production"
    );
    expect(agenticAdministrationRoutes.map(({ path }) => path)).toEqual([
      Paths.models,
    ]);
  });
});
