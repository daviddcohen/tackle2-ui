import { useIsFetching } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import { rest } from "msw";
import { MemoryRouter, Route, Routes } from "react-router-dom";

import { DevPaths } from "@app/Paths";
import { Agent, ModelProjection, Skill, SkillCollection } from "@app/agentic";
import { HUB_AGENTIC_PATHS } from "@app/api/rest/agentic/paths";
import {
  AgenticFixtures,
  agenticError,
  recordAgenticWrites,
  stubAgentic,
} from "@app/test-config/agentic-stubs";
import { withCapabilities } from "@app/test-config/capabilities";
import { chooseFromMenu } from "@app/test-config/menu-keyboard";
import { render, screen, waitFor, within } from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import SkillCollectionDetail from "./skill-collection-detail";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);
jest.mock("react-router-dom", () => jest.requireActual("react-router-dom"));

const mockGrantedScopes: { all: boolean } = { all: true };
jest.mock("@app/auth", () => ({
  ...jest.requireActual("@app/auth"),
  useHasSomeScopes: () => mockGrantedScopes.all,
}));

const collection: SkillCollection = {
  id: "1",
  name: "Java modernization foundation",
  description: "Focused skills for Java.",
  skills: [
    { id: "2", name: "Spring Boot to Quarkus migration" },
    { id: "1", name: "EJB to CDI conversion patterns" },
  ],
};

const skills: Skill[] = [
  {
    id: "1",
    name: "EJB to CDI conversion patterns",
    description: "Patterns for EJB.",
    sourceType: "inline",
    loadPolicy: "rule",
  },
  {
    id: "2",
    name: "Spring Boot to Quarkus migration",
    description: "Guidance for Quarkus.",
    sourceType: "git",
  },
];

const agents = [
  {
    id: "1",
    name: "Code Migrator",
    model: { id: "9", name: "Claude 3.7 Sonnet" },
    skillCollections: [{ id: "1", name: collection.name }],
  },
  {
    id: "2",
    name: "Unrelated Agent",
    model: { id: "9", name: "Claude 3.7 Sonnet" },
    skillCollections: [],
  },
] as unknown as Agent[];

const models = [
  {
    id: "9",
    name: "Claude 3.7 Sonnet",
    provider: { id: "1", name: "Anthropic Production" },
  },
] as unknown as ModelProjection[];

const useEndpoints = (overrides: { agents?: AgenticFixtures["agents"] } = {}) =>
  stubAgentic(server, {
    skillCollections: [collection],
    skills,
    agents: overrides.agents ?? agents,
    models,
  });

const renderPage = () =>
  render(
    <MemoryRouter initialEntries={["/skills/collections/1"]}>
      <Routes>
        <Route
          path={DevPaths.skillCollectionDetails}
          element={<SkillCollectionDetail />}
        />
      </Routes>
    </MemoryRouter>
  );

/** The list page's stand-in: says "settled" once no query is fetching. */
const SkillsListStandIn = () => (
  <p>{useIsFetching() === 0 ? "Skills list, settled" : "Skills list"}</p>
);

describe("SkillCollectionDetail", () => {
  afterEach(() => {
    mockGrantedScopes.all = true;
  });

  it("shows the description in the header and the two sections", async () => {
    useEndpoints();
    renderPage();

    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Java modernization foundation",
      })
    ).toBeInTheDocument();
    expect(screen.getByText("Focused skills for Java.")).toBeInTheDocument();

    expect(
      screen.getByRole("heading", { name: "Skills (2)" })
    ).toBeInTheDocument();
    const skillRows = within(
      screen.getByRole("grid", { name: "Skills" })
    ).getAllByRole("row");
    // Header, then the skills by name with their description and source.
    expect(skillRows[1]).toHaveTextContent("EJB to CDI conversion patterns");
    expect(
      await within(skillRows[2]).findByText("Guidance for Quarkus.")
    ).toBeInTheDocument();
    expect(within(skillRows[2]).getByText("Git")).toBeInTheDocument();
    // Only the rule carries the marker.
    expect(
      await within(skillRows[1]).findByText("Always followed")
    ).toBeInTheDocument();
    expect(within(skillRows[2]).queryByText("Always followed")).toBeNull();

    expect(
      await screen.findByRole("heading", { name: "Used by agents (1)" })
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Agents that use this skill collection use all of its skills in every stage they run, unless a migration plan excludes them."
      )
    ).toBeInTheDocument();
    const agentsGrid = screen.getByRole("grid", { name: "Used by agents" });
    expect(
      within(agentsGrid).getByRole("link", { name: "Code Migrator" })
    ).toBeInTheDocument();
    expect(
      await within(agentsGrid).findByText("Anthropic Production")
    ).toBeInTheDocument();
    expect(
      within(agentsGrid).queryByText("Unrelated Agent")
    ).not.toBeInTheDocument();
  });

  it("lists the entries named by a repository or image, with no link", async () => {
    stubAgentic(server, {
      skillCollections: [
        {
          ...collection,
          skills: [{ id: "1", name: "EJB to CDI conversion patterns" }],
          sourceEntries: [
            {
              name: "plan",
              sourceType: "oci",
              location: "quay.io/konveyor/skills:latest",
            },
          ],
        },
      ],
      skills,
      agents,
      models,
    });
    renderPage();

    expect(
      await screen.findByRole("heading", { name: "Skills (2)" })
    ).toBeInTheDocument();
    const [, cardRow, entryRow] = within(
      screen.getByRole("grid", { name: "Skills" })
    ).getAllByRole("row");
    expect(
      within(cardRow).getByRole("link", {
        name: "EJB to CDI conversion patterns",
      })
    ).toBeInTheDocument();
    expect(entryRow).toHaveTextContent("plan");
    expect(within(entryRow).queryByRole("link")).toBeNull();
    expect(
      within(entryRow).getByText("quay.io/konveyor/skills:latest")
    ).toBeInTheDocument();
    expect(within(entryRow).getByText("OCI image")).toBeInTheDocument();
  });

  it("says when the Hub reports the collection not ready, with its reason", async () => {
    stubAgentic(server, {
      skillCollections: [
        {
          ...collection,
          readiness: {
            ready: false,
            message: 'SkillCard "skf-missing" is not Ready',
          },
        },
      ],
      skills,
      agents,
      models,
    });
    renderPage();

    expect(
      await screen.findByRole("heading", {
        level: 2,
        name: /This skill collection is not ready/,
      })
    ).toBeInTheDocument();
    expect(
      screen.getByText("Agents that use it cannot run until it is fixed.")
    ).toBeInTheDocument();
    expect(
      screen.getByText('SkillCard "skf-missing" is not Ready')
    ).toBeInTheDocument();
  });

  it("says the skills of its image are being read, not that it is broken", async () => {
    stubAgentic(server, {
      skillCollections: [
        {
          ...collection,
          image: "quay.io/konveyor/skills:1",
          isEnumerating: true,
        },
      ],
      skills: skills.map((skill) => ({ ...skill, generatedBy: "1" })),
      agents,
      models,
    });
    renderPage();

    expect(
      await screen.findByRole("heading", {
        level: 2,
        name: /Reading the skills in this image/,
      })
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Its skills show here once they are read. Agents that use it wait until then."
      )
    ).toBeInTheDocument();
    expect(screen.queryByText(/is not ready/)).toBeNull();
  });

  it("has no readiness warning for a ready collection", async () => {
    stubAgentic(server, {
      skillCollections: [{ ...collection, readiness: { ready: true } }],
      skills,
      agents,
      models,
    });
    renderPage();
    await screen.findByRole("heading", { name: "Skills (2)" });
    expect(screen.queryByText(/is not ready/)).toBeNull();
  });

  it("says where an image collection's skills come from, and keeps its Edit off", async () => {
    stubAgentic(server, {
      skillCollections: [{ ...collection, image: "quay.io/konveyor/skills:1" }],
      skills: skills.map((skill) => ({ ...skill, generatedBy: "1" })),
      agents: [],
      models,
    });
    renderPage();
    const user = userEvent.setup();

    expect(
      await screen.findByText(
        "Generated from the image quay.io/konveyor/skills:1."
      )
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Actions" }));
    const edit = screen.getByRole("menuitem", { name: "Edit" });
    expect(edit).toHaveAttribute("aria-disabled", "true");
    await user.hover(edit);
    expect(
      await screen.findByText(
        "Its skills come from the image quay.io/konveyor/skills:1 and cannot be changed here."
      )
    ).toBeInTheDocument();
  });

  it("disables Delete while an agent uses a skill the collection generates", async () => {
    stubAgentic(server, {
      skillCollections: [{ ...collection, image: "quay.io/konveyor/skills:1" }],
      skills: skills.map((skill) => ({ ...skill, generatedBy: "1" })),
      // Uses a generated skill directly, not the collection.
      agents: [
        {
          ...agents[1],
          skills: [{ id: "2", name: "Spring Boot to Quarkus migration" }],
        },
      ],
      models,
    });
    renderPage();
    const user = userEvent.setup();

    await screen.findByRole("heading", { name: "Skills (2)" });
    await user.click(screen.getByRole("button", { name: "Actions" }));
    const remove = screen.getByRole("menuitem", { name: "Delete" });
    await waitFor(() =>
      expect(remove).toHaveAttribute("aria-disabled", "true")
    );
    await user.hover(remove);
    expect(
      await screen.findByText(
        "Unrelated Agent uses skills this collection generates from its image, which are deleted with the collection. Remove those skills from that agent before deleting the collection."
      )
    ).toBeInTheDocument();
  });

  it("disables Delete while another collection names a skill the collection generates", async () => {
    // Deleting it would delete the card the other collection names, which
    // the controller then reads not Ready, and its Agents with it.
    stubAgentic(server, {
      skillCollections: [
        { ...collection, image: "quay.io/konveyor/skills:1" },
        {
          id: "2",
          name: "Team skills",
          description: "",
          skills: [{ id: "2", name: "Spring Boot to Quarkus migration" }],
        },
      ],
      skills: skills.map((skill) => ({ ...skill, generatedBy: "1" })),
      agents: [],
      models,
    });
    renderPage();
    const user = userEvent.setup();

    await screen.findByRole("heading", { name: "Skills (2)" });
    await user.click(screen.getByRole("button", { name: "Actions" }));
    const remove = screen.getByRole("menuitem", { name: "Delete" });
    await waitFor(() =>
      expect(remove).toHaveAttribute("aria-disabled", "true")
    );
    await user.hover(remove);
    expect(
      await screen.findByText(
        "The collection Team skills names skills this collection generates from its image, which are deleted with this collection. Remove those skills from that collection before deleting this one."
      )
    ).toBeInTheDocument();
  });

  it("says None for an agent with no model", async () => {
    useEndpoints({
      agents: [{ ...agents[0], model: { id: "", name: "" } }],
    });
    renderPage();
    const agentsGrid = await screen.findByRole("grid", {
      name: "Used by agents",
    });
    const [, row] = within(agentsGrid).getAllByRole("row");
    expect(await within(row).findByText("None")).toBeInTheDocument();
  });

  it("says what agents get without plan exclusions where a plan cannot exclude a skill", async () => {
    withCapabilities({ skillExclusions: false });
    useEndpoints();
    renderPage();

    expect(
      await screen.findByRole("heading", { name: "Used by agents (1)" })
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Agents that use this skill collection use all of its skills in every stage they run."
      )
    ).toBeInTheDocument();
    expect(screen.queryByText(/unless a migration plan excludes/)).toBeNull();
  });

  it("has no header description without stored descriptions", async () => {
    withCapabilities({ entityDescriptions: false });
    useEndpoints();
    renderPage();

    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Java modernization foundation",
      })
    ).toBeInTheDocument();
    expect(screen.queryByText("Focused skills for Java.")).toBeNull();
    // Skill descriptions are stored, so the skills keep theirs.
    expect(
      await screen.findByText("Guidance for Quarkus.")
    ).toBeInTheDocument();
  });

  it("disables Delete while agents use the collection", async () => {
    useEndpoints();
    renderPage();
    const user = userEvent.setup();

    await screen.findByRole("heading", { name: "Used by agents (1)" });
    await user.click(screen.getByRole("button", { name: "Actions" }));
    const remove = screen.getByRole("menuitem", { name: "Delete" });
    await waitFor(() =>
      expect(remove).toHaveAttribute("aria-disabled", "true")
    );
    await user.hover(remove);
    expect(
      await screen.findByText(
        "Used by 1 agent. Remove it from that agent before deleting it."
      )
    ).toBeInTheDocument();
  });

  it("disables Delete while an agent the Agents list leaves out uses the collection", async () => {
    useEndpoints({ agents: [] });
    // The Hub's whole Agents list, unfiltered: gitops-agent has no managed
    // label, and the Hub would delete the collection it names.
    server.use(
      rest.get(`*${HUB_AGENTIC_PATHS.agents}`, (req, res, ctx) =>
        req.url.searchParams.has("filter")
          ? undefined
          : res(
              ctx.json([
                {
                  metadata: { name: "gitops-agent" },
                  spec: { image: "agent", skillCollections: [{ ref: "1" }] },
                },
              ])
            )
      )
    );
    renderPage();
    const user = userEvent.setup();

    // The Agents list does not show it.
    expect(
      await screen.findByText("No agent uses this skill collection.")
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Actions" }));
    const remove = screen.getByRole("menuitem", { name: "Delete" });
    await waitFor(() =>
      expect(remove).toHaveAttribute("aria-disabled", "true")
    );
    await user.hover(remove);
    expect(
      await screen.findByText(
        "Used by gitops-agent, an agent created outside the Hub that the Agents list does not show. Remove the collection from it before deleting it."
      )
    ).toBeInTheDocument();
  });

  it("does not claim the collection is unused when the agents fail to load", async () => {
    useEndpoints({
      agents: agenticError(500),
    });
    renderPage();
    const user = userEvent.setup();

    await screen.findByRole("heading", {
      level: 1,
      name: "Java modernization foundation",
    });
    expect(
      await screen.findByRole("heading", { name: "Used by agents" })
    ).toBeInTheDocument();
    expect(
      screen.queryByText("No agent uses this skill collection.")
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Actions" }));
    await user.hover(screen.getByRole("menuitem", { name: "Delete" }));
    expect(
      await screen.findByText("Usage could not be checked. Try again later.")
    ).toBeInTheDocument();
  });

  it("leaves for the list before the deleted collection could be read again", async () => {
    let isDeleted = false;
    let readsAfterDelete = 0;
    useEndpoints({
      // No agent uses the collection, so Delete is enabled.
      agents: [],
    });
    stubAgentic(server, {
      skillCollections: ({ id }) => {
        if (!isDeleted || id == null) return [collection];
        readsAfterDelete++;
        return agenticError(404);
      },
    });
    recordAgenticWrites(server, "skillCollections", {
      delete: () => {
        isDeleted = true;
      },
    });
    render(
      <MemoryRouter initialEntries={["/skills/collections/1"]}>
        <Routes>
          <Route
            path={DevPaths.skillCollectionDetails}
            element={<SkillCollectionDetail />}
          />
          <Route path={DevPaths.skills} element={<SkillsListStandIn />} />
        </Routes>
      </MemoryRouter>
    );
    const user = userEvent.setup();

    await screen.findByRole("heading", { level: 1, name: collection.name });
    await user.click(screen.getByRole("button", { name: "Actions" }));
    await user.click(screen.getByRole("menuitem", { name: "Delete" }));
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Delete" })
    );

    // The page is gone before the invalidated queries re-render it, so the
    // detail query never asks for the deleted collection (a 404).
    // Once no query is fetching, every read the delete set off is answered.
    expect(await screen.findByText("Skills list, settled")).toBeInTheDocument();
    expect(readsAfterDelete).toBe(0);
  });

  it("returns focus to Actions when Edit or Delete closes", async () => {
    // No agent uses the collection, so Delete is enabled.
    useEndpoints({ agents: [] });
    renderPage();
    const user = userEvent.setup();
    await screen.findByRole("heading", { level: 1, name: collection.name });
    const toggle = screen.getByRole("button", { name: "Actions" });
    await user.click(toggle);
    await waitFor(() =>
      expect(
        screen.getByRole("menuitem", { name: "Delete" })
      ).not.toHaveAttribute("aria-disabled", "true")
    );
    await user.click(toggle);
    for (const item of ["Edit", "Delete"]) {
      await chooseFromMenu(user, toggle, item);
      await screen.findByRole("dialog");
      await user.keyboard("{Escape}");
      // A modal that fades out returns focus once it is gone.
      await waitFor(() => expect(toggle).toHaveFocus());
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    }
  });

  it("has no Actions menu without the write scope", async () => {
    mockGrantedScopes.all = false;
    useEndpoints();
    renderPage();

    await screen.findByRole("heading", {
      level: 1,
      name: "Java modernization foundation",
    });
    expect(
      screen.queryByRole("button", { name: "Actions" })
    ).not.toBeInTheDocument();
  });
});
