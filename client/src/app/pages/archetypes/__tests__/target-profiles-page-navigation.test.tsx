import { QueryClient } from "@tanstack/react-query";

import { screen, within } from "@app/test-config/test-utils";

import {
  mockUseHasSomeScopes,
  renderPage,
  resetMockState,
  serve,
} from "./target-profiles-page.helpers";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);
jest.mock("react-router-dom", () => jest.requireActual("react-router-dom"));
jest.mock("@app/Constants", () => ({
  ...jest.requireActual("@app/Constants"),
  isAgenticEnabled: true,
}));
jest.mock("@app/auth", () => ({
  ...jest.requireActual("@app/auth"),
  useHasSomeScopes: (scopes: string[]) => mockUseHasSomeScopes(scopes),
}));

beforeEach(resetMockState);

describe("TargetProfilesPage: trail and not found", () => {
  it("replaces another archetype's drawer at the end of the trail", async () => {
    serve();
    renderPage({
      pathname: "/archetypes/1/target-profiles",
      state: {
        breadcrumbs: [
          { title: "Archetypes", path: "/archetypes" },
          {
            title: ".NET Framework Application",
            path: "/archetypes?ar:activeItem=2",
          },
        ],
      },
    });

    const crumbs = screen.getByRole("navigation", { name: "Breadcrumb" });
    expect(
      await within(crumbs).findByRole("link", { name: "Java EE Application" })
    ).toBeInTheDocument();
    expect(
      within(crumbs)
        .getAllByRole("listitem")
        .map((item) => item.textContent)
    ).toEqual(["Archetypes", "Java EE Application", "Target profiles"]);
  });

  it("reads 'Archetype not found' for a missing archetype", async () => {
    let archetypeRequests = 0;
    serve({
      archetypeResolver: (_req, res, ctx) => {
        archetypeRequests += 1;
        return res(ctx.status(404));
      },
    });
    // Retries on, as in the app: a 404 is still said after one request.
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: 3 } },
    });
    renderPage("/archetypes/99/target-profiles", undefined, queryClient);

    expect(
      await screen.findByRole("heading", { name: "Archetype not found" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Back to archetypes" })
    ).toBeInTheDocument();
    expect(archetypeRequests).toBe(1);
  });
});
