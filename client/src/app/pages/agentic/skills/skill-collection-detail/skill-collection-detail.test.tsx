import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";

import { DEFAULT_REFETCH_INTERVAL } from "@app/Constants";
import { DevPaths } from "@app/Paths";
import { Agent, ModelProjection, Skill, SkillCollection } from "@app/agentic";
import {
  AgenticFixtures,
  agenticError,
  defaultReply,
  recordAgenticWrites,
  stubAgentic,
} from "@app/test-config/agentic-stubs";
import {
  act,
  render,
  screen,
  waitFor,
  within,
} from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import SkillCollectionDetail from "./skill-collection-detail";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);
jest.mock("react-router", () => jest.requireActual("react-router"));

const mockGrantedScopes = { all: true };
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
    verificationStatus: "verified",
  },
] as unknown as ModelProjection[];

const serve = (fixtures: AgenticFixtures = {}) =>
  stubAgentic(server, {
    skillCollections: [collection],
    skills,
    agents,
    models,
    ...fixtures,
  });

const renderPage = () =>
  render(
    <MemoryRouter initialEntries={["/skills/collections/1"]}>
      <Routes>
        <Route
          path={DevPaths.skillCollectionDetails}
          element={<SkillCollectionDetail />}
        />
        <Route path={DevPaths.skills} element={<p>Skills list</p>} />
      </Routes>
    </MemoryRouter>
  );

/** Opens the Actions menu of the loaded page and returns one item. */
const openAction = async (name: string) => {
  await userEvent.click(await screen.findByRole("button", { name: "Actions" }));
  return screen.findByRole("menuitem", { name });
};

describe("SkillCollectionDetail", () => {
  beforeEach(() => {
    mockGrantedScopes.all = true;
    serve();
  });

  it("shows the collection's description, skills and agents", async () => {
    renderPage();

    expect(
      await screen.findByRole("heading", { level: 1, name: collection.name })
    ).toBeInTheDocument();
    expect(screen.getByText("Focused skills for Java.")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Skills (2)" })
    ).toBeInTheDocument();
    // Header, then the skills by name.
    const [, rule, git] = within(
      screen.getByRole("grid", { name: "Skills" })
    ).getAllByRole("row");
    expect(rule).toHaveTextContent("EJB to CDI conversion patterns");
    expect(
      await within(rule).findByText("Always followed")
    ).toBeInTheDocument();
    expect(within(git).getByText("Guidance for Quarkus.")).toBeInTheDocument();
    expect(within(git).getByText("Git")).toBeInTheDocument();

    const agentsGrid = await screen.findByRole("grid", {
      name: "Used by agents",
    });
    expect(
      within(agentsGrid).getByRole("link", { name: "Code Migrator" })
    ).toBeInTheDocument();
    expect(
      await within(agentsGrid).findByText("Anthropic Production")
    ).toBeInTheDocument();
    expect(within(agentsGrid).queryByText("Unrelated Agent")).toBeNull();
  });

  it("lists the entries named by a repository or image, with no link", async () => {
    serve({
      skillCollections: [
        {
          ...collection,
          skills: [],
          sourceEntries: [
            {
              name: "plan",
              sourceType: "oci",
              location: "quay.io/konveyor/skills:latest",
            },
          ],
        },
      ],
    });
    renderPage();

    const grid = await screen.findByRole("grid", { name: "Skills" });
    expect(within(grid).getByText("plan")).toBeInTheDocument();
    expect(
      within(grid).getByText("quay.io/konveyor/skills:latest")
    ).toBeInTheDocument();
    expect(within(grid).queryByRole("link")).toBeNull();
  });

  it("says when the Hub reports the collection not ready, with its reason", async () => {
    const message = 'SkillCard "skf-missing" is not Ready';
    serve({
      skillCollections: [
        { ...collection, readiness: { ready: false, message } },
      ],
    });
    renderPage();
    expect(
      await screen.findByRole("heading", {
        name: /This skill collection is not ready/,
      })
    ).toBeInTheDocument();
    expect(screen.getByText(message)).toBeInTheDocument();
  });

  describe("made from an image", () => {
    const image = "quay.io/konveyor/skills:1";
    const generated = skills.map((skill) => ({ ...skill, generatedBy: "1" }));

    afterEach(() => {
      jest.useRealTimers();
    });

    it("says that its image is being read, then shows the skills found in it", async () => {
      jest.useFakeTimers();
      let isRead = false;
      serve({
        skillCollections: () => [
          isRead
            ? { ...collection, image, readiness: { ready: true } }
            : { ...collection, image, skills: [], isEnumerating: true },
        ],
        skills: () => (isRead ? generated : []),
      });
      renderPage();
      expect(
        await screen.findByRole("heading", {
          name: /Reading the skills in this image/,
        })
      ).toBeInTheDocument();

      isRead = true;
      expect(
        await screen.findByText("Guidance for Quarkus.", undefined, {
          timeout: 2 * DEFAULT_REFETCH_INTERVAL,
        })
      ).toBeInTheDocument();
    });

    it("shows the image, and offers it in Edit", async () => {
      serve({
        skillCollections: [{ ...collection, image }],
        skills: generated,
      });
      renderPage();
      expect(await screen.findByText(image)).toBeInTheDocument();
      await userEvent.click(await openAction("Edit"));
      expect(
        await screen.findByRole("textbox", { name: "Image reference" })
      ).toHaveValue(image);
    });

    it("keeps Delete off while an agent or another collection uses its skills", async () => {
      const used = [{ id: "2", name: "Spring Boot to Quarkus migration" }];
      serve({
        skillCollections: [
          { ...collection, image },
          { id: "2", name: "Team skills", description: "", skills: used },
        ],
        skills: generated,
        agents: [{ ...agents[1], skills: used }],
      });
      renderPage();
      await userEvent.hover(await openAction("Delete"));
      expect(
        await screen.findByText(
          "Its skills are used by Team skills and Unrelated Agent."
        )
      ).toBeInTheDocument();
    });
  });

  it("keeps Edit and Delete off for a collection Konveyor manages", async () => {
    serve({
      skillCollections: [{ ...collection, operatorManaged: true }],
      agents: [],
    });
    renderPage();
    const edit = await openAction("Edit");
    expect(edit).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("menuitem", { name: "Delete" })).toHaveAttribute(
      "aria-disabled",
      "true"
    );
    await userEvent.hover(edit);
    expect(
      await screen.findByText(
        "Managed by Konveyor. Changes are reverted automatically."
      )
    ).toBeInTheDocument();
  });

  it("keeps Delete off while an agent uses the collection", async () => {
    renderPage();
    await screen.findByRole("heading", { name: "Used by agents (1)" });
    const remove = await openAction("Delete");
    expect(remove).toHaveAttribute("aria-disabled", "true");
    await userEvent.hover(remove);
    expect(await screen.findByText("Used by agents.")).toBeInTheDocument();
  });

  it("does not claim the collection is unused when the agents cannot be read", async () => {
    serve({ agents: agenticError(403) });
    renderPage();
    expect(
      await screen.findByRole("heading", { name: "Used by agents" })
    ).toBeInTheDocument();
    expect(screen.queryByText("None")).toBeNull();
    await userEvent.hover(await openAction("Delete"));
    expect(
      await screen.findByText("Usage could not be checked. Try again later.")
    ).toBeInTheDocument();
  });

  it("deletes the collection and leaves for the list", async () => {
    serve({ agents: [] });
    const writes = recordAgenticWrites(server, "skillCollections", {
      delete: defaultReply,
    });
    renderPage();
    const remove = await openAction("Delete");
    await waitFor(() =>
      expect(remove).not.toHaveAttribute("aria-disabled", "true")
    );
    await userEvent.click(remove);
    await userEvent.click(
      within(await screen.findByRole("dialog")).getByRole("button", {
        name: "Delete",
      })
    );
    expect(await screen.findByText("Skills list")).toBeInTheDocument();
    expect(writes.delete).toEqual(["1"]);
  });

  it("has no Actions menu without the write scope", async () => {
    mockGrantedScopes.all = false;
    renderPage();
    await screen.findByRole("heading", { level: 1, name: collection.name });
    expect(screen.queryByRole("button", { name: "Actions" })).toBeNull();
  });

  it("deleted elsewhere, keeps an open form until it closes, then says not found", async () => {
    let isDeleted = false;
    let missing = 0;
    serve({
      skillCollections: ({ id }) => {
        if (!isDeleted || id == null) return [collection];
        missing += 1;
        return agenticError(404);
      },
    });
    renderPage();
    await userEvent.click(await openAction("Edit"));
    const name = within(await screen.findByRole("dialog")).getByRole(
      "textbox",
      { name: "Name" }
    );
    await userEvent.type(name, " typed");

    isDeleted = true;
    act(() => {
      window.dispatchEvent(new Event("focus"));
    });
    await waitFor(() => expect(missing).toBe(1));
    await act(async () => {});
    expect(name).toBeInTheDocument();
    expect(name).toHaveValue(`${collection.name} typed`);

    await userEvent.keyboard("{Escape}");
    expect(
      await screen.findByRole("heading", { name: "Skill collection not found" })
    ).toBeInTheDocument();
  });
});
