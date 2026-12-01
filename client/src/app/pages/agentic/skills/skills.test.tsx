import userEvent from "@testing-library/user-event";
import { BrowserRouter } from "react-router-dom";

import { Agent, Skill, SkillCollection } from "@app/agentic";
import {
  agenticSkillCollectionsWriteScopes,
  agenticSkillsWriteScopes,
} from "@app/scopes";
import {
  AgenticFixtures,
  agenticError,
  defaultReply,
  recordAgenticWrites,
  stubAgentic,
  stubAgenticError,
  stubAgenticPending,
} from "@app/test-config/agentic-stubs";
import { withCapabilities } from "@app/test-config/capabilities";
import { chooseFromMenu } from "@app/test-config/menu-keyboard";
import { render, screen, waitFor, within } from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import SkillsPage from "./skills";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);
// setupTests stubs useLocation; the tabs and the tables keep state in the URL.
jest.mock("react-router-dom", () => jest.requireActual("react-router-dom"));

const mockGrantedScopes: { all: boolean; scopes: string[] } = {
  all: true,
  scopes: [],
};
jest.mock("@app/auth", () => ({
  ...jest.requireActual("@app/auth"),
  useHasSomeScopes: (required: string[]) =>
    mockGrantedScopes.all ||
    required.some((scope) => mockGrantedScopes.scopes.includes(scope)),
}));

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
  // A real adapter without associations: usage is unknown.
  { id: "3", name: "Unknown usage", description: "", sourceType: "git" },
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

const useEndpoints = ({
  skillList = skills,
  collectionList = collections,
}: {
  skillList?: Skill[];
  collectionList?: AgenticFixtures["skillCollections"];
} = {}) =>
  stubAgentic(server, {
    skills: skillList,
    skillCollections: collectionList,
    agents,
  });

// The tables persist to the URL through document.location, so use the
// browser history rather than a MemoryRouter.
const renderAt = (search = "") => {
  window.history.pushState({}, "", `/skills${search}`);
  return render(
    <BrowserRouter>
      <SkillsPage />
    </BrowserRouter>
  );
};

const rowOf = async (name: string) =>
  (await screen.findByRole("link", { name })).closest("tr") as HTMLElement;

describe("SkillsPage", () => {
  afterEach(() => {
    mockGrantedScopes.all = true;
    mockGrantedScopes.scopes = [];
  });

  it("describes the page in attach words", async () => {
    useEndpoints();
    renderAt();

    expect(
      await screen.findByText(
        "Skills give agents migration knowledge. Attach a skill to an agent, archetype, target profile or application, or add it to a skill collection, so agents can use it."
      )
    ).toBeInTheDocument();
  });

  it("lists skills with their source, a rule marker and their usage", async () => {
    useEndpoints();
    renderAt();

    expect(
      await screen.findByRole("columnheader", { name: "Usage" })
    ).not.toHaveAttribute("aria-sort");
    const checklist = await rowOf("API compatibility checklist");
    // The tab set has an accessible name, on the tablist itself.
    expect(
      screen.getByRole("tablist", { name: "Skills and skill collections" })
    ).toBeInTheDocument();
    expect(within(checklist).getByText("Inline")).toBeInTheDocument();
    expect(within(checklist).getByText("Always followed")).toBeInTheDocument();
    // Collections come after agents (origin order).
    // Each count is its own unbreakable span. jsdom puts a space around
    // every element in a name; browsers do not (e2e visual-consistency).
    const usage = await within(checklist).findByRole("link", {
      name: (name) =>
        name.replace(/\s+,/g, ",") === "3 agents, 1 collection, 1 archetype",
    });
    expect(usage).toHaveAttribute("href", "/skills/1?tab=usage");
    // It wraps between counts only: each count is its own element.
    for (const count of ["3 agents", "1 collection", "1 archetype"]) {
      expect(within(usage).getByText(count)).toBeInTheDocument();
    }

    const jakarta = await rowOf("Jakarta EE namespace migration");
    expect(within(jakarta).getByText("OCI image")).toBeInTheDocument();
    expect(within(jakarta).queryByText("Always followed")).toBeNull();
    // In collections only: still in use, so not "None".
    expect(
      await within(jakarta).findByRole("link", { name: "2 collections" })
    ).toBeInTheDocument();

    expect(
      screen.queryByRole("link", { name: "Java modernization foundation" })
    ).not.toBeInTheDocument();
  });

  it("marks a skill the Hub reports not Ready, with the controller's message", async () => {
    const user = userEvent.setup();
    const reason =
      "inline content is not a valid skill: SKILL.md has no frontmatter";
    useEndpoints({
      skillList: [
        { ...skills[0], readiness: { ready: false, message: reason } },
        { ...skills[1], readiness: { ready: true } },
        // Not reported yet (no Ready condition for the current spec).
        skills[2],
      ],
    });
    renderAt();

    const checklist = await rowOf("API compatibility checklist");
    const marker = within(checklist).getByRole("img", {
      name: `This skill is not ready. ${reason}`,
    });
    expect(marker).toHaveAttribute("tabindex", "0");
    await user.hover(marker);
    const tooltip = await screen.findByRole("tooltip");
    expect(tooltip).toHaveTextContent("This skill is not ready");
    expect(tooltip).toHaveTextContent(reason);
    // The rule marker stays.
    expect(within(checklist).getByText("Always followed")).toBeInTheDocument();

    for (const name of ["Jakarta EE namespace migration", "Unused skill"]) {
      expect(
        within(await rowOf(name)).queryByRole("img", { name: /not ready/ })
      ).toBeNull();
    }
  });

  it("marks a skill collection the Hub reports not Ready", async () => {
    const user = userEvent.setup();
    const reason =
      'skill "api-checklist": SkillCard "api-checklist" is not Ready';
    useEndpoints({
      collectionList: [
        { ...collections[0], readiness: { ready: false, message: reason } },
        { ...collections[1], readiness: { ready: true } },
      ],
    });
    renderAt("?tab=collections");

    const foundation = await rowOf("Java modernization foundation");
    const marker = within(foundation).getByRole("img", {
      name: `This skill collection is not ready. ${reason}`,
    });
    await user.hover(marker);
    expect(await screen.findByRole("tooltip")).toHaveTextContent(reason);
    expect(
      within(await rowOf("Single skill pack")).queryByRole("img", {
        name: /not ready/,
      })
    ).toBeNull();
  });

  it("does not mark an image collection whose skills are still being read", async () => {
    useEndpoints({
      collectionList: [
        {
          ...collections[0],
          image: "quay.io/konveyor/skills:1",
          isEnumerating: true,
        },
      ],
    });
    renderAt("?tab=collections");

    const foundation = await rowOf("Java modernization foundation");
    expect(within(foundation).queryByRole("img")).toBeNull();
  });

  it("says Unavailable for the usage the server leaves out", async () => {
    // On the Hub associations are unknown for every skill at once (the
    // attachments could not be read), not for one of a list.
    useEndpoints({ skillList: [skills[3]] });
    renderAt();

    const unknown = await rowOf("Unknown usage");
    expect(within(unknown).getByText("Unavailable")).toBeInTheDocument();
  });

  it("leaves archetypes, target profiles and applications out of the usage without Hub-scope skills", async () => {
    withCapabilities({ hubScopeSkills: false });
    useEndpoints();
    renderAt();

    expect(
      screen.getByText(
        "Skills give agents migration knowledge. Attach a skill to an agent, or add it to a skill collection, so agents can use it."
      )
    ).toBeInTheDocument();
    const checklist = await rowOf("API compatibility checklist");
    expect(
      await within(checklist).findByRole("link", {
        name: (name) => name.replace(/\s+,/g, ",") === "3 agents, 1 collection",
      })
    ).toHaveAttribute("href", "/skills/1?tab=usage");
  });

  it("keeps the skill Description column without stored descriptions of other resources", async () => {
    // Skills store their description; the capability covers the others.
    withCapabilities({ entityDescriptions: false });
    useEndpoints();
    renderAt();

    const checklist = await rowOf("API compatibility checklist");
    expect(
      within(checklist).getByText("Review criteria for external API contracts.")
    ).toBeInTheDocument();
  });

  it("returns focus to the toolbar kebab when Import skill file closes", async () => {
    useEndpoints();
    renderAt();
    const user = userEvent.setup();
    await rowOf("API compatibility checklist");

    const toggle = screen.getByRole("button", { name: "Skill actions" });
    await chooseFromMenu(user, toggle, "Import skill file");
    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByRole("heading", { name: "Import skill file" })
    ).toBeInTheDocument();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(toggle).toHaveFocus());
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("says None only for a skill with no usage once the collections are known", async () => {
    useEndpoints();
    renderAt();

    const unused = await rowOf("Unused skill");
    expect(await within(unused).findByText("None")).toBeInTheDocument();
  });

  it("shows a skeleton, not None, while the collections load", async () => {
    useEndpoints();
    stubAgenticPending(server, "skillCollections");
    renderAt();

    const unused = await rowOf("Unused skill");
    expect(within(unused).getByText("Loading")).toBeInTheDocument();
    expect(within(unused).queryByText("None")).toBeNull();
  });

  it("says Unavailable, not None, when the collections fail", async () => {
    useEndpoints({ collectionList: agenticError(403) });
    renderAt();

    const unused = await rowOf("Unused skill");
    expect(await within(unused).findByText("Unavailable")).toBeInTheDocument();
    expect(within(unused).queryByText("None")).toBeNull();
  });

  it("disables Delete with the reason while the skill is in use", async () => {
    useEndpoints();
    renderAt();
    const user = userEvent.setup();

    const checklist = await rowOf("API compatibility checklist");
    await user.click(
      within(checklist).getByRole("button", { name: "Kebab toggle" })
    );
    const remove = await screen.findByRole("menuitem", { name: "Delete" });
    expect(remove).toHaveAttribute("aria-disabled", "true");
    // The reason is the item's description and its tooltip on hover.
    expect(remove).toHaveAccessibleDescription(
      "This skill is attached to 3 agents and 1 archetype, and is in 1 skill collection. Remove it from them before deleting it."
    );
    await user.hover(remove);
    expect(
      await screen.findByText(
        "This skill is attached to 3 agents and 1 archetype, and is in 1 skill collection. Remove it from them before deleting it.",
        { selector: '[role="tooltip"] *' }
      )
    ).toBeInTheDocument();
  });

  it("keeps the skills an image collection generates, and that collection, read-only", async () => {
    useEndpoints({
      skillList: [
        {
          id: "bundle-plan",
          name: "bundle-plan",
          description: "",
          sourceType: "oci",
          associations: [],
          generatedBy: "bundle",
        },
      ],
      collectionList: [
        {
          id: "bundle",
          name: "Konveyor bundle",
          description: "",
          skills: [{ id: "bundle-plan", name: "bundle-plan" }],
          image: "quay.io/konveyor/skills:latest",
        },
      ],
    });
    renderAt();
    const user = userEvent.setup();

    const generated = await rowOf("bundle-plan");
    await user.click(
      within(generated).getByRole("button", { name: "Kebab toggle" })
    );
    const reason =
      "Generated from the image of skill collection Konveyor bundle. Each read of the image overwrites it, and deleting the collection deletes it.";
    await waitFor(() =>
      expect(
        screen.getByRole("menuitem", { name: "Edit" })
      ).toHaveAccessibleDescription(reason)
    );
    expect(screen.getByRole("menuitem", { name: "Delete" })).toHaveAttribute(
      "aria-disabled",
      "true"
    );
    expect(
      screen.getByRole("menuitem", { name: "Delete" })
    ).toHaveAccessibleDescription(reason);
    await user.keyboard("{Escape}");

    await user.click(screen.getByRole("tab", { name: "Skill collections" }));
    const bundle = await rowOf("Konveyor bundle");
    await user.click(
      within(bundle).getByRole("button", { name: "Kebab toggle" })
    );
    const edit = await screen.findByRole("menuitem", { name: "Edit" });
    expect(edit).toHaveAttribute("aria-disabled", "true");
    expect(edit).toHaveAccessibleDescription(
      "Its skills come from the image quay.io/konveyor/skills:latest and cannot be changed here."
    );
  });

  it.each([
    { tab: "skills", search: "", name: "API compatibility checklist" },
    {
      tab: "collections",
      search: "?tab=collections",
      name: "Java modernization foundation",
    },
  ])(
    "names the $tab row actions header, with one header per cell",
    async ({ search, name }) => {
      useEndpoints();
      renderAt(search);
      const row = await rowOf(name);
      const headers = screen.getAllByRole("columnheader");
      expect(headers[headers.length - 1]).toHaveAccessibleName("Row actions");
      expect(
        screen.queryByLabelText("extra column after table data")
      ).toBeNull();
      expect(within(row).getAllByRole("cell")).toHaveLength(headers.length);
    }
  );

  it("lists skill collections on their tab", async () => {
    useEndpoints();
    renderAt("?tab=collections");

    const foundation = await rowOf("Java modernization foundation");
    expect(
      within(foundation).getByRole("link", { name: "2 skills" })
    ).toHaveAttribute("href", "/skills/collections/1");
    expect(
      await within(foundation).findByRole("link", { name: "2 agents" })
    ).toHaveAttribute("href", "/skills/collections/1#used-by-agents");

    // One object in a cell is its name.
    const single = await rowOf("Single skill pack");
    expect(
      within(single).getByRole("link", {
        name: "Jakarta EE namespace migration",
      })
    ).toHaveAttribute("href", "/skills/2");
    expect(await within(single).findByText("None")).toBeInTheDocument();
  });

  it("counts the entries a collection names by repository or image", async () => {
    useEndpoints({
      collectionList: [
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
          name: "Image entry only",
          description: "",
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
    renderAt("?tab=collections");

    const gitops = await rowOf("GitOps pack");
    expect(
      within(gitops).getByRole("link", { name: "2 skills" })
    ).toHaveAttribute("href", "/skills/collections/3");
    // One entry is its name, with no skill page to link to.
    const imageOnly = await rowOf("Image entry only");
    const skillsCell = imageOnly.querySelector(
      '[data-label="Skills"]'
    ) as HTMLElement;
    expect(skillsCell).toHaveTextContent(/^plan$/);
    expect(within(skillsCell).queryByRole("link")).toBeNull();
  });

  it("hides the collections' Description column without stored descriptions", async () => {
    withCapabilities({ entityDescriptions: false });
    useEndpoints();
    renderAt("?tab=collections");

    const foundation = await rowOf("Java modernization foundation");
    expect(
      screen.queryByRole("columnheader", { name: "Description" })
    ).toBeNull();
    expect(
      screen.getByRole("columnheader", { name: "Skills" })
    ).toBeInTheDocument();
    expect(
      within(foundation).queryByText("Focused skills for Java.")
    ).toBeNull();
    expect(
      await within(foundation).findByRole("link", { name: "2 agents" })
    ).toBeInTheDocument();
  });

  it("shows a skeleton in the Agents cell while agents load", async () => {
    useEndpoints();
    const release = stubAgenticPending(server, "agents");
    renderAt("?tab=collections");

    const single = await rowOf("Single skill pack");
    expect(within(single).getByText("Loading")).toBeInTheDocument();
    expect(within(single).queryByText("None")).not.toBeInTheDocument();
    release();
    expect(await within(single).findByText("None")).toBeInTheDocument();
  });

  it("says Unavailable and blocks Delete when agents fail to load", async () => {
    useEndpoints();
    stubAgenticError(server, "agents", 500);
    renderAt("?tab=collections");
    const user = userEvent.setup();

    const single = await rowOf("Single skill pack");
    // agenticRetry retries a 5xx once after react-query's 1 s back-off.
    expect(
      await within(single).findByText("Unavailable", {}, { timeout: 5000 })
    ).toBeInTheDocument();
    expect(within(single).queryByText("None")).not.toBeInTheDocument();
    const foundation = await rowOf("Java modernization foundation");
    expect(within(foundation).getByText("Unavailable")).toBeInTheDocument();

    await user.click(
      within(single).getByRole("button", { name: "Kebab toggle" })
    );
    const remove = await screen.findByRole("menuitem", { name: "Delete" });
    expect(remove).toHaveAttribute("aria-disabled", "true");
    // The reason is the item's description and its tooltip on hover.
    expect(remove).toHaveAccessibleDescription(
      "Usage could not be checked. Try again later."
    );
    await user.hover(remove);
    expect(
      await screen.findByText("Usage could not be checked. Try again later.", {
        selector: '[role="tooltip"] *',
      })
    ).toBeInTheDocument();
  });

  it("shows the create actions in the empty states", async () => {
    useEndpoints({ skillList: [], collectionList: [] });
    renderAt();

    expect(await screen.findByText("No skills yet")).toBeInTheDocument();
    expect(
      screen.getByText("Create a skill, or import one from a Markdown file.")
    ).toBeInTheDocument();
    expect(
      screen.getAllByRole("button", { name: "Create skill" })
    ).toHaveLength(2);
    expect(
      screen.getByRole("button", { name: "Import skill file" })
    ).toBeInTheDocument();

    await userEvent
      .setup()
      .click(screen.getByRole("tab", { name: "Skill collections" }));
    expect(
      await screen.findByText("No skill collections yet")
    ).toBeInTheDocument();
    expect(
      screen.getAllByRole("button", { name: "Create skill collection" })
    ).toHaveLength(2);
  });

  describe("modals opened from the row kebab", () => {
    // Hidden too: an open modal hides the page from the accessibility tree.
    const kebabIn = (row: HTMLElement) =>
      within(row).getByRole("button", { name: "Kebab toggle", hidden: true });

    it.each([
      { tab: "skills", search: "", name: "Unused skill" },
      {
        tab: "collections",
        search: "?tab=collections",
        name: "Single skill pack",
      },
    ])(
      "returns focus to the $tab row kebab when Edit or Delete closes",
      async ({ search, name }) => {
        useEndpoints();
        renderAt(search);
        const user = userEvent.setup();
        const toggle = kebabIn(await rowOf(name));
        // Delete is enabled once the usage is known.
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
          await waitFor(() => expect(toggle).toHaveFocus());
          await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
        }
      }
    );

    it("returns focus to the collection's kebab once the list is back after a save", async () => {
      useEndpoints();
      // The refetch after the save waits, so the list shows its loading
      // state in place of the rows. The hold starts when the PUT arrives:
      // the save first reads the collection, as the Hub's PUT replaces the
      // whole spec.
      let release = () => {};
      const writes = recordAgenticWrites(server, "skillCollections", {
        update: () => {
          release = stubAgenticPending(server, "skillCollections");
        },
      });
      renderAt("?tab=collections");
      const user = userEvent.setup();
      const toggle = kebabIn(await rowOf("Single skill pack"));
      await chooseFromMenu(user, toggle, "Edit");
      const dialog = await screen.findByRole("dialog");
      await user.type(
        within(dialog).getByRole("textbox", { name: "Description" }),
        "One skill."
      );
      await user.click(within(dialog).getByRole("button", { name: "Save" }));
      await waitFor(() => expect(writes.update).toHaveLength(1));
      await waitFor(() => expect(toggle).not.toBeInTheDocument());

      release();
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      const row = await rowOf("Single skill pack");
      await waitFor(() => expect(kebabIn(row)).toHaveFocus());
    });

    it.each([
      {
        tab: "skills",
        search: "",
        name: "Unused skill",
        group: "skills" as const,
        id: "4",
        create: "Create skill",
      },
      {
        tab: "collections",
        search: "?tab=collections",
        name: "Single skill pack",
        group: "skillCollections" as const,
        id: "2",
        create: "Create skill collection",
      },
    ])(
      "moves focus to $create once a $tab delete is confirmed",
      async ({ search, name, group, id, create }) => {
        useEndpoints();
        const writes = recordAgenticWrites(server, group, {
          delete: defaultReply,
        });
        renderAt(search);
        const user = userEvent.setup();
        const toggle = kebabIn(await rowOf(name));
        await user.click(toggle);
        await waitFor(() =>
          expect(
            screen.getByRole("menuitem", { name: "Delete" })
          ).not.toHaveAttribute("aria-disabled", "true")
        );
        await user.click(toggle);
        await chooseFromMenu(user, toggle, "Delete");
        const dialog = await screen.findByRole("dialog");
        within(dialog).getByRole("button", { name: "Delete" }).focus();
        await user.keyboard("{Enter}");
        await waitFor(() => expect(writes.delete).toEqual([id]));
        expect(
          screen.getByRole("button", { name: create, hidden: true })
        ).toHaveFocus();
      }
    );
  });

  describe("without write scopes", () => {
    beforeEach(() => {
      mockGrantedScopes.all = false;
    });

    it("hides create, import and row actions", async () => {
      useEndpoints();
      renderAt();

      await rowOf("API compatibility checklist");
      expect(
        screen.queryByRole("button", { name: "Create skill" })
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "Skill actions" })
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "Kebab toggle" })
      ).not.toBeInTheDocument();
    });

    it("says where skills come from in the empty states", async () => {
      useEndpoints({ skillList: [], collectionList: [] });
      renderAt();

      expect(
        await screen.findByText("Skills appear here once they are created.")
      ).toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "Create skill" })
      ).not.toBeInTheDocument();

      await userEvent
        .setup()
        .click(screen.getByRole("tab", { name: "Skill collections" }));
      expect(
        await screen.findByText(
          "Skill collections appear here once they are created."
        )
      ).toBeInTheDocument();
    });

    it("gates each tab on its own scope", async () => {
      mockGrantedScopes.scopes = [...agenticSkillCollectionsWriteScopes];
      useEndpoints();
      renderAt();

      await rowOf("API compatibility checklist");
      expect(
        screen.queryByRole("button", { name: "Create skill" })
      ).not.toBeInTheDocument();

      await userEvent
        .setup()
        .click(screen.getByRole("tab", { name: "Skill collections" }));
      expect(
        await screen.findByRole("button", { name: "Create skill collection" })
      ).toBeInTheDocument();
      await waitFor(() =>
        expect(
          screen.getAllByRole("button", { name: "Kebab toggle" })
        ).toHaveLength(2)
      );
      expect(agenticSkillsWriteScopes).not.toEqual(
        agenticSkillCollectionsWriteScopes
      );
    });
  });
});
