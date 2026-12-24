import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import { BrowserRouter } from "react-router";

import { Agent, Skill, SkillCollection } from "@app/agentic";
import { NotificationsContext } from "@app/components/NotificationsContext";
import { agenticKeys } from "@app/queries/agentic/keys";
import { agenticSkillCollectionsWriteScopes } from "@app/scopes";
import {
  AgenticFixtures,
  defaultReply,
  recordAgenticWrites,
  stubAgentic,
  stubAgenticError,
} from "@app/test-config/agentic-stubs";
import { withoutCapabilities } from "@app/test-config/capabilities";
import {
  createMockNotifications,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import SkillsPage from "./skills";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);
// setupTests stubs useLocation; the tabs and the tables keep state in the URL.
jest.mock("react-router", () => jest.requireActual("react-router"));

/** The write scopes the user has; undefined means all of them. */
let mockGrantedScopes: string[] | undefined;
jest.mock("@app/auth", () => ({
  ...jest.requireActual("@app/auth"),
  useHasSomeScopes: (required: string[]) =>
    mockGrantedScopes?.some((scope) => required.includes(scope)) ?? true,
}));

type User = ReturnType<typeof userEvent.setup>;

const association = (id: string) => ({
  scope: "agent" as const,
  resource: { id, name: `Agent ${id}` },
});

const skills: Skill[] = [
  {
    id: "1",
    name: "API compatibility checklist",
    description: "Review criteria for external API contracts.",
    sourceType: "inline",
    loadPolicy: "rule",
    associations: [
      ...["1", "2", "3"].map(association),
      {
        scope: "archetype" as const,
        resource: { id: 1, name: "Java EE Application" },
      },
    ],
  },
  {
    id: "2",
    name: "Jakarta EE namespace migration",
    description: "",
    sourceType: "oci",
    associations: [],
  },
  {
    id: "4",
    name: "Unused skill",
    description: "",
    sourceType: "inline",
    associations: [],
  },
];

const collections: SkillCollection[] = [
  {
    id: "1",
    name: "Java modernization foundation",
    description: "Focused skills for Java.",
    skills: [
      { id: "1", name: "API compatibility checklist" },
      { id: "2", name: "Jakarta EE namespace migration" },
    ],
  },
  {
    id: "2",
    name: "Single skill pack",
    description: "",
    skills: [{ id: "2", name: "Jakarta EE namespace migration" }],
  },
];

const agents = [
  { id: "1", name: "Code Migrator", skillCollections: [{ id: "1" }] },
  {
    id: "2",
    name: "Migration Proposal Agent",
    skillCollections: [{ id: "1" }],
  },
] as unknown as Agent[];

const serve = (fixtures: AgenticFixtures = {}) =>
  stubAgentic(server, {
    skills,
    skillCollections: collections,
    agents,
    ...fixtures,
  });

// The tables persist to the URL through document.location, so use the
// browser history rather than a MemoryRouter.
const renderAt = (search = "", queryClient = new QueryClient()) => {
  window.history.pushState({}, "", `/skills${search}`);
  const { pushNotification, ...rest } = createMockNotifications();
  render(
    <QueryClientProvider client={queryClient}>
      <NotificationsContext.Provider value={{ pushNotification, ...rest }}>
        <BrowserRouter>
          <SkillsPage />
        </BrowserRouter>
      </NotificationsContext.Provider>
    </QueryClientProvider>
  );
  return { pushNotification };
};

/** A usage link's name: jsdom puts a space around every element in a name. */
const usage = (text: string) => (name: string) =>
  name.replace(/\s+,/g, ",") === text;

const rowOf = async (name: string) =>
  (await screen.findByRole("link", { name })).closest("tr") as HTMLElement;

const openKebab = async (user: User, name: string) => {
  await user.click(
    within(await rowOf(name)).getByRole("button", {
      name: `Actions for ${name}`,
    })
  );
};
const menuItem = (name: string) => screen.findByRole("menuitem", { name });

/** Chooses a file in the toolbar's import. */
const importFile = (file: File) =>
  fireEvent.change(screen.getByTestId("import-skill-file"), {
    target: { files: [file] },
  });

const COLLECTIONS = "?tab=collections";

describe("SkillsPage", () => {
  beforeEach(() => {
    mockGrantedScopes = undefined;
    serve();
  });

  it("lists skills with their source, a rule marker and their usage", async () => {
    renderAt();

    const checklist = await rowOf("API compatibility checklist");
    expect(within(checklist).getByText("Inline")).toBeInTheDocument();
    expect(within(checklist).getByText("Always followed")).toBeInTheDocument();
    expect(
      await within(checklist).findByRole("link", {
        name: usage("3 agents, 1 collection, 1 archetype"),
      })
    ).toHaveAttribute("href", "/skills/1?tab=usage");

    // A skill that is only in collections is still in use.
    const jakarta = await rowOf("Jakarta EE namespace migration");
    expect(within(jakarta).getByText("OCI image")).toBeInTheDocument();
    expect(within(jakarta).getByText("2 collections")).toBeInTheDocument();
    expect(
      within(await rowOf("Unused skill")).getByText("None")
    ).toBeInTheDocument();
  });

  it("filters the skills by source", async () => {
    renderAt();
    const unused = await rowOf("Unused skill");
    await userEvent.click(screen.getAllByRole("button", { name: "Name" })[0]);
    await userEvent.click(await menuItem("Source"));
    await userEvent.click(
      screen.getByRole("combobox", { name: "Type to filter" })
    );
    await userEvent.click(
      within(await menuItem("OCI image")).getByRole("checkbox")
    );
    await waitFor(() => expect(unused).not.toBeInTheDocument());
    expect(await rowOf("Jakarta EE namespace migration")).toBeInTheDocument();
  });

  it("lists skill collections on their tab", async () => {
    serve({
      skillCollections: [
        ...collections,
        {
          id: "3",
          name: "GitOps pack",
          description: "",
          skills: [{ id: "2", name: "Jakarta EE namespace migration" }],
          sourceEntries: [
            {
              name: "rules",
              sourceType: "git",
              location: "https://github.com/org/skills",
            },
          ],
        },
        {
          id: "4",
          name: "Quarkus bundle",
          description: "",
          skills: [],
          image: "quay.io/konveyor/quarkus-skills:1",
          isEnumerating: true,
        },
      ],
    });
    renderAt(COLLECTIONS);

    const foundation = await rowOf("Java modernization foundation");
    expect(within(foundation).getByText("2 skills")).toBeInTheDocument();
    expect(
      await within(foundation).findByRole("link", { name: "2 agents" })
    ).toHaveAttribute("href", "/skills/collections/1#used-by-agents");

    // A cell with one item shows its name instead of a count.
    const single = await rowOf("Single skill pack");
    expect(
      within(single).getByRole("link", {
        name: "Jakarta EE namespace migration",
      })
    ).toHaveAttribute("href", "/skills/2");
    expect(within(single).getByText("None")).toBeInTheDocument();
    // An entry from a repository counts as a skill.
    expect(
      within(await rowOf("GitOps pack")).getByText("2 skills")
    ).toBeInTheDocument();
    expect(
      within(await rowOf("Quarkus bundle")).getByText(
        "Reading the skills in this image"
      )
    ).toBeInTheDocument();
  });

  it("with every capability off, counts agents and collections only and hides the collections' Description", async () => {
    withoutCapabilities();
    renderAt();
    expect(
      await within(await rowOf("API compatibility checklist")).findByRole(
        "link",
        { name: usage("3 agents, 1 collection") }
      )
    ).toBeInTheDocument();

    await userEvent.click(
      screen.getByRole("tab", { name: "Skill collections" })
    );
    await rowOf("Java modernization foundation");
    expect(
      screen.queryByRole("columnheader", { name: "Description" })
    ).toBeNull();
  });

  it.each([
    { search: "", name: "API compatibility checklist" },
    { search: COLLECTIONS, name: "Java modernization foundation" },
  ])("marks $name not ready, with the Hub's reason", async (row) => {
    const readiness = { ready: false, message: "SKILL.md has no frontmatter" };
    serve({
      skills: [{ ...skills[0], readiness }],
      skillCollections: [{ ...collections[0], readiness }],
    });
    renderAt(row.search);

    await userEvent.click(
      within(await rowOf(row.name)).getByRole("button", { name: "Not ready" })
    );
    expect(await screen.findByRole("dialog")).toHaveTextContent(
      readiness.message
    );
  });

  it("says Unavailable, not None, when the collections cannot be read", async () => {
    stubAgenticError(server, "skillCollections", 403);
    renderAt();
    const unused = await rowOf("Unused skill");
    expect(await within(unused).findByText("Unavailable")).toBeInTheDocument();
  });

  it("says Unavailable and blocks Delete when the agents cannot be read", async () => {
    stubAgenticError(server, "agents", 403);
    renderAt(COLLECTIONS);
    const single = await rowOf("Single skill pack");
    expect(await within(single).findByText("Unavailable")).toBeInTheDocument();

    await openKebab(userEvent.setup(), "Single skill pack");
    expect(await menuItem("Delete")).toHaveAccessibleDescription(
      "Usage could not be checked. Try again later."
    );
  });

  it("disables Delete with the reason while the skill is in use", async () => {
    renderAt();
    await openKebab(userEvent.setup(), "API compatibility checklist");
    const remove = await menuItem("Delete");
    expect(remove).toHaveAttribute("aria-disabled", "true");
    expect(remove).toHaveAccessibleDescription(
      "This skill is attached to 3 agents and 1 archetype, and is in 1 skill collection. Remove it from them before deleting it."
    );
  });

  it("keeps the skills of an image collection read-only, and says that its Delete deletes them", async () => {
    serve({
      skills: [{ ...skills[2], name: "bundle-plan", generatedBy: "bundle" }],
      skillCollections: [
        {
          id: "bundle",
          name: "Konveyor bundle",
          description: "",
          skills: [{ id: "4", name: "bundle-plan" }],
          image: "quay.io/konveyor/skills:latest",
        },
      ],
    });
    renderAt();
    const user = userEvent.setup();

    await openKebab(user, "bundle-plan");
    for (const action of ["Edit", "Delete"]) {
      const item = await menuItem(action);
      expect(item).toHaveAttribute("aria-disabled", "true");
      await waitFor(() =>
        expect(item).toHaveAccessibleDescription(
          "Managed by skill collection Konveyor bundle."
        )
      );
    }
    await user.keyboard("{Escape}");

    await user.click(screen.getByRole("tab", { name: "Skill collections" }));
    await openKebab(user, "Konveyor bundle");
    const remove = await menuItem("Delete");
    await waitFor(() =>
      expect(remove).not.toHaveAttribute("aria-disabled", "true")
    );
    await user.click(remove);
    expect(
      await screen.findByText(
        "Konveyor bundle and its skills will be deleted. This action cannot be undone."
      )
    ).toBeInTheDocument();
  });

  it("offers Create and Import in the empty states", async () => {
    serve({ skills: [], skillCollections: [] });
    renderAt();
    expect(await screen.findByText("No skills yet")).toBeInTheDocument();
    // The button is in the toolbar and in the empty state.
    expect(
      screen.getAllByRole("button", { name: "Create skill" })
    ).toHaveLength(2);
    expect(
      screen.getByRole("button", { name: "Import skill file" })
    ).toBeInTheDocument();

    await userEvent.click(
      screen.getByRole("tab", { name: "Skill collections" })
    );
    expect(
      await screen.findByText("No skill collections yet")
    ).toBeInTheDocument();
    expect(
      screen.getAllByRole("button", { name: "Create skill collection" })
    ).toHaveLength(2);
  });

  it.each([
    { group: "skills" as const, search: "" },
    { group: "skillCollections" as const, search: COLLECTIONS },
  ])("offers Try again when the $group cannot be read", async (tab) => {
    stubAgenticError(server, tab.group, 403);
    renderAt(tab.search);
    expect(
      await screen.findByRole("button", { name: "Try again" })
    ).toBeInTheDocument();
  });

  it.each([
    { group: "skills" as const, search: "", name: "Unused skill" },
    {
      group: "skillCollections" as const,
      search: COLLECTIONS,
      name: "Single skill pack",
    },
  ])(
    "keeps the rows of the $group and says so when a later read fails",
    async (tab) => {
      const queryClient = new QueryClient();
      renderAt(tab.search, queryClient);
      const row = await rowOf(tab.name);

      stubAgenticError(server, tab.group, 403);
      void queryClient.refetchQueries(agenticKeys.list(tab.group));
      expect(
        await screen.findByRole("heading", {
          name: /The information shown could not be refreshed/,
        })
      ).toBeInTheDocument();
      expect(row).toBeInTheDocument();
    }
  );

  it.each([
    {
      group: "skills" as const,
      search: "",
      name: "Unused skill",
      id: "4",
      create: "Create skill",
    },
    {
      group: "skillCollections" as const,
      search: COLLECTIONS,
      name: "Single skill pack",
      id: "2",
      create: "Create skill collection",
    },
  ])("deletes $name once confirmed", async (row) => {
    const writes = recordAgenticWrites(server, row.group, {
      delete: defaultReply,
    });
    renderAt(row.search);
    const user = userEvent.setup();
    await openKebab(user, row.name);
    // Delete is off until the usage is known.
    await waitFor(async () =>
      expect(await menuItem("Delete")).not.toHaveAttribute("aria-disabled")
    );
    await user.click(await menuItem("Delete"));
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent(row.name);
    expect(writes.delete).toEqual([]);
    await user.click(within(dialog).getByRole("button", { name: "Delete" }));

    await waitFor(() => expect(writes.delete).toEqual([row.id]));
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: row.create, hidden: true })
      ).toHaveFocus()
    );
  });

  it("imports a skill file into Create skill, which is empty again after Cancel", async () => {
    renderAt();
    const user = userEvent.setup();
    await rowOf("Unused skill");
    importFile(new File(["# Logging\nUse JSON."], "logging.md"));

    let dialog = within(
      await screen.findByRole("dialog", { name: "Create skill" })
    );
    await waitFor(() =>
      expect(dialog.getByRole("textbox", { name: /^Content/ })).toHaveValue(
        "# Logging\nUse JSON."
      )
    );
    expect(dialog.getByRole("textbox", { name: /^Name/ })).toHaveValue(
      "Logging"
    );
    await user.click(dialog.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    await user.click(screen.getByRole("button", { name: "Create skill" }));
    dialog = within(
      await screen.findByRole("dialog", { name: "Create skill" })
    );
    expect(dialog.getByRole("textbox", { name: /^Content/ })).toHaveValue("");
  });

  it("refuses to import a file that is too large or not text, and says why", async () => {
    const { pushNotification } = renderAt();
    await rowOf("Unused skill");

    importFile(new File(["x".repeat(1024 * 1024 + 1)], "huge.md"));
    await waitFor(() =>
      expect(pushNotification).toHaveBeenCalledWith({
        title: "huge.md was not imported",
        message: "Max file size of 1MB exceeded. Upload a smaller file.",
        variant: "danger",
      })
    );
    importFile(new File(["png"], "logo.png", { type: "image/png" }));
    await waitFor(() =>
      expect(pushNotification).toHaveBeenCalledWith({
        title: "logo.png was not imported",
        message: "Upload a Markdown or text file.",
        variant: "danger",
      })
    );
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("offers changes only on the tab the user may change", async () => {
    mockGrantedScopes = agenticSkillCollectionsWriteScopes;
    renderAt();
    await rowOf("Unused skill");
    expect(screen.queryByRole("button", { name: "Create skill" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Actions for / })).toBeNull();

    await userEvent.click(
      screen.getByRole("tab", { name: "Skill collections" })
    );
    await rowOf("Single skill pack");
    expect(
      screen.getByRole("button", { name: "Create skill collection" })
    ).toBeInTheDocument();
    expect(
      screen.getAllByRole("button", { name: /^Actions for / })
    ).toHaveLength(2);
  });
});
