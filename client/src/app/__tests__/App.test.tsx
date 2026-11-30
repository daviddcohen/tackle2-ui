import { matchRoutes } from "react-router-dom";

import { render, screen, waitFor } from "@app/test-config/test-utils";

import App from "../App";
import { Paths } from "../Paths";

describe("App shell", () => {
  beforeEach(() => window.history.pushState({}, "", Paths.applications));

  // jsdom is narrower than PatternFly's sidebar breakpoint, so the sidebar
  // renders collapsed (aria-hidden): role queries need `hidden: true`.
  //
  // test-utils renders inside AuthProvider, which picks NoAuthStrategy here
  // (AUTH_REQUIRED unset, NODE_ENV=test): there is no MasqueradeAuthStrategy,
  // as in a production build or an OIDC session.
  it("renders without the masquerade auth strategy or prototype controls", async () => {
    const consoleError = jest.spyOn(console, "error");

    render(<App />);

    expect(
      await screen.findByRole("navigation", { name: "Nav", hidden: true })
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(
        screen.getByRole("link", {
          name: "sidebar.applicationInventory",
          hidden: true,
        })
      ).toBeInTheDocument()
    );
    expect(
      document.querySelector("[data-prototype-slot]")
    ).not.toBeInTheDocument();
    expect(consoleError).not.toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.stringContaining("MasqueradeAuthStrategy"),
      })
    );
    consoleError.mockRestore();
  });

  it("hides the agentic UI when AGENTIC_ENABLED is off", async () => {
    render(<App />);

    expect(
      await screen.findByRole("navigation", { name: "Nav", hidden: true })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "sidebar.agents", hidden: true })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "sidebar.planRuns", hidden: true })
    ).not.toBeInTheDocument();
  });
});

const loadWithEnv = (env: Record<string, string>) => {
  let modules:
    | {
        constants: typeof import("../Constants");
        routes: typeof import("../Routes");
      }
    | undefined;
  jest.isolateModules(() => {
    jest.doMock("../env", () => ({
      ENV: {
        NODE_ENV: "production",
        MOCK: "off",
        AUTH_REQUIRED: "false",
        AGENTIC_ENABLED: "false",
        ...env,
      },
    }));
    modules = {
      constants: jest.requireActual("../Constants"),
      routes: jest.requireActual("../Routes"),
    };
  });
  jest.dontMock("../env");
  if (modules == null) throw new Error("modules not loaded");
  return modules;
};

describe("feature flags", () => {
  it("registers no agentic routes without AGENTIC_ENABLED", () => {
    const { routes } = loadWithEnv({ AGENTIC_ENABLED: "false" });
    expect(routes.agenticRoutes).toHaveLength(0);
    expect(routes.agenticAdministrationRoutes).toHaveLength(0);
  });

  it("registers the agentic routes with AGENTIC_ENABLED", () => {
    const { routes } = loadWithEnv({ AGENTIC_ENABLED: "true" });
    expect(routes.agenticRoutes.map((route) => route.path)).toContain(
      Paths.planRuns
    );
    // Providers also needs its capability, which MOCK off leaves off
    // (Routes.test.tsx covers it on).
    expect(
      routes.agenticAdministrationRoutes.map((route) => route.path)
    ).toEqual([Paths.models]);
  });

  it("never enables the prototype outside a development bundle", () => {
    // jest runs with NODE_ENV=test, like a production bundle it is not
    // "development", so the prototype stays off even with the mock on.
    const { constants } = loadWithEnv({
      AGENTIC_ENABLED: "true",
      MOCK: "stub",
    });
    expect(constants.isAgenticEnabled).toBe(true);
    expect(constants.isPrototypeEnabled).toBe(false);
  });
});

describe("route matching", () => {
  // React Router 6 ranks routes by specificity, so a fixed segment wins over
  // an id param at the same position.
  let routes: { path: string }[] = [];
  beforeAll(() => {
    const loaded = loadWithEnv({ AGENTIC_ENABLED: "true" }).routes;
    routes = [...loaded.migrationRoutes, ...loaded.agenticRoutes].map(
      ({ path }) => ({ path })
    );
  });
  const matchedPath = (pathname: string) =>
    matchRoutes(routes, pathname)?.[0].route.path;

  it("prefers the inventory's fixed pages over the application id", () => {
    expect(matchedPath("/applications/application-imports")).toBe(
      Paths.applicationsImports
    );
    expect(matchedPath("/applications/12")).toBe(Paths.applicationDetails);
    // Any other segment is an application id; the detail page sends one that
    // is not a number to the inventory.
    expect(matchedPath("/applications/analysis-tab")).toBe(
      Paths.applicationDetails
    );
  });

  it("matches nested agentic detail pages by their full path", () => {
    expect(matchedPath("/plan-runs/1/stages/2")).toBe(Paths.stageRunDetails);
    expect(matchedPath("/skills/collections/1")).toBe(
      Paths.skillCollectionDetails
    );
    expect(matchedPath("/skills/1")).toBe(Paths.skillDetails);
  });
});
