import { QueryClient } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";

import { ARCHETYPE_QUERY_KEY } from "@app/queries/archetypes";
import { agenticError } from "@app/test-config/agentic-stubs";
import { act, screen, waitFor, within } from "@app/test-config/test-utils";

import {
  archetype,
  mockGrantedScopes,
  mockUseHasSomeScopes,
  plans,
  renderPage,
  resetMockState,
  row,
  serve,
  skill,
  skills,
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

describe("TargetProfilesPage: header and columns", () => {
  it("names the page by its leaf and explains what a profile is", async () => {
    serve();
    renderPage();

    expect(
      await screen.findByRole("heading", { name: "Target profiles", level: 1 })
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "A target profile is where applications in this archetype are going. Assign a migration plan to each profile."
      )
    ).toBeInTheDocument();
    const crumbs = screen.getByRole("navigation", { name: "Breadcrumb" });
    expect(
      await within(crumbs).findByRole("link", { name: "Java EE Application" })
    ).toBeInTheDocument();
  });

  it("shows the assigned plan and the profile's skills as labels", async () => {
    serve();
    renderPage();

    const quarkus = await row("Quarkus 3.x");
    expect(
      screen.getAllByRole("columnheader").map((header) => header.textContent)
    ).toEqual([
      "Name",
      "Generators",
      "Analysis profile",
      "Migration plan",
      "Skills",
      "Row actions",
    ]);
    expect(
      within(quarkus).getByRole("link", { name: "Java EE to Quarkus" })
    ).toHaveAttribute("href", "/migration-plans/1");
    // Every skill by name, like the generators: no count to open.
    expect(
      within(quarkus).getByRole("link", {
        name: "Quarkus best practices (Always followed)",
      })
    ).toHaveAttribute("href", "/skills/4");
    expect(
      within(quarkus).queryByRole("button", { name: /skills/ })
    ).toBeNull();

    const liftAndShift = await row("OpenShift lift and shift");
    // Neither an analysis profile nor a plan.
    expect(within(liftAndShift).getAllByText("Not assigned")).toHaveLength(2);
    expect(
      within(liftAndShift).getByRole("link", {
        name: "Containerization standards",
      })
    ).toBeInTheDocument();
  });

  it("matches skills and plans to a profile by its whole id", async () => {
    // Ids that share digits: 1, 10 and 11. Skill ids are strings that read
    // like another profile's id.
    serve({
      archetypeResolver: (_req, res, ctx) =>
        res(
          ctx.json({
            ...archetype,
            profiles: [
              { id: 1, name: "Profile one", generators: [] },
              { id: 10, name: "Profile ten", generators: [] },
              { id: 11, name: "Profile eleven", generators: [] },
            ],
          })
        ),
      planList: [
        {
          ...plans[0],
          migrationPaths: [
            {
              archetype: { id: 1, name: "Java EE Application" },
              targetProfile: { id: 1, name: "Profile one" },
            },
          ],
        },
      ],
      skillList: [
        skill("10", "Skill of one", 1),
        skill("1", "Skill of ten", 10),
        skill("110", "Skill of eleven", 11),
      ],
    });
    renderPage();

    const linksOf = async (profile: string) =>
      within(await row(profile))
        .queryAllByRole("link")
        .map((link) => [link.textContent, link.getAttribute("href")]);
    expect(await linksOf("Profile one")).toEqual([
      ["Java EE to Quarkus", "/migration-plans/1"],
      ["Skill of one", "/skills/10"],
    ]);
    expect(await linksOf("Profile ten")).toEqual([
      ["Skill of ten", "/skills/1"],
    ]);
    expect(await linksOf("Profile eleven")).toEqual([
      ["Skill of eleven", "/skills/110"],
    ]);
    // Neither an analysis profile nor a plan.
    expect(
      within(await row("Profile ten")).getAllByText("Not assigned")
    ).toHaveLength(2);
    expect(
      within(await row("Profile eleven")).getAllByText("Not assigned")
    ).toHaveLength(2);
  });

  it("says once, in the Skills header, when agents use a profile's skills", async () => {
    serve({
      skillList: [...skills, skill("6", "Database migration patterns", 12)],
    });
    renderPage();

    const liftAndShift = await row("OpenShift lift and shift");
    // Both profiles are migration paths of the archetype: one sentence for all.
    expect(
      within(liftAndShift)
        .getAllByRole("link")
        .map((link) => link.textContent)
    ).toEqual(["Containerization standards", "Database migration patterns"]);
    await userEvent.click(
      screen.getByRole("button", { name: "More about target profile skills" })
    );
    expect(
      await screen.findByText(
        "Agents can use these skills in every stage when a migration plan runs on this target profile."
      )
    ).toBeInTheDocument();
  });

  it("keeps the Hub columns and says Unavailable when plans and skills fail", async () => {
    serve({
      planList: agenticError(403),
      skillList: agenticError(403),
    });
    renderPage();

    expect(
      await screen.findByText("Migration plans and skills could not be loaded")
    ).toBeInTheDocument();
    const quarkus = await row("Quarkus 3.x");
    expect(within(quarkus).getAllByText("Unavailable")).toHaveLength(2);
    expect(within(quarkus).getByText("Java EE to Quarkus")).toBeInTheDocument();
    // Only the analysis profile column, which does not depend on plans.
    expect(
      within(await row("OpenShift lift and shift")).getAllByText("Not assigned")
    ).toHaveLength(1);
  });

  it("keeps the rows when a background poll fails", async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    serve();
    renderPage(undefined, undefined, queryClient);
    await row("Quarkus 3.x");

    let failedPolls = 0;
    serve({
      archetypeResolver: (_req, res, ctx) => {
        failedPolls += 1;
        return res(ctx.status(500));
      },
    });
    await act(() =>
      queryClient.refetchQueries({ queryKey: [ARCHETYPE_QUERY_KEY, "1"] })
    );

    await waitFor(() => expect(failedPolls).toBe(1));
    await waitFor(() =>
      expect(
        queryClient.getQueryState([ARCHETYPE_QUERY_KEY, "1"])?.status
      ).toBe("error")
    );
    expect(
      screen.getByRole("cell", { name: "Quarkus 3.x" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("cell", { name: "OpenShift lift and shift" })
    ).toBeInTheDocument();
    expect(screen.queryByText(/There was an error retrieving data/)).toBeNull();
  });

  it("offers Create target profile in the empty state for writers", async () => {
    serve({
      archetypeResolver: (_req, res, ctx) =>
        res(ctx.json({ ...archetype, profiles: [] })),
    });
    renderPage();

    expect(
      await screen.findByRole("heading", { name: "No target profiles yet" })
    ).toBeInTheDocument();
    const buttons = screen.getAllByRole("button", {
      name: "Create target profile",
    });
    expect(buttons).toHaveLength(2);
    // One in the toolbar, one in the empty state, each with its own id.
    expect(new Set(buttons.map(({ id }) => id)).size).toBe(2);
  });

  it("says profiles appear once created, with no action, for read-only users", async () => {
    mockGrantedScopes.all = false;
    serve({
      archetypeResolver: (_req, res, ctx) =>
        res(ctx.json({ ...archetype, profiles: [] })),
    });
    renderPage();

    expect(
      await screen.findByRole("heading", { name: "No target profiles yet" })
    ).toBeInTheDocument();
    expect(
      screen.getByText("Target profiles appear here once they are created.")
    ).toBeInTheDocument();
    expect(screen.queryByText(/^Create a target profile/)).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Create target profile" })
    ).toBeNull();
  });
});
