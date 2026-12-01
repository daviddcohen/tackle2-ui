import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import { rest } from "msw";

import {
  Agent,
  Skill,
  SkillCollection,
  SkillCollectionRequest,
} from "@app/agentic";
import { HUB_AGENTIC_PATHS } from "@app/api/rest/agentic/paths";
import { NotificationsContext } from "@app/components/NotificationsContext";
import { agenticKeys } from "@app/queries/agentic";
import {
  AgenticWriteLog,
  AgenticWriteReplies,
  agenticError,
  defaultReply,
  recordAgenticWrites,
  stubAgentic,
  stubAgenticError,
} from "@app/test-config/agentic-stubs";
import { withCapabilities } from "@app/test-config/capabilities";
import {
  act,
  createMockNotifications,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import {
  SkillCollectionForm,
  SkillCollectionModal,
} from "./skill-collection-form";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);

const mockGrantedScopes = { agents: true };
jest.mock("@app/auth", () => {
  const scopes = jest.requireActual("@app/scopes");
  return {
    ...jest.requireActual("@app/auth"),
    useHasSomeScopes: (required: string[]) =>
      required === scopes.agenticAgentsWriteScopes
        ? mockGrantedScopes.agents
        : true,
  };
});

const skills: Skill[] = [
  {
    id: "1",
    name: "Corporate coding standards",
    description: "",
    sourceType: "inline",
    content: "# Corporate coding standards",
  },
  { id: "2", name: "Quarkus", description: "", sourceType: "inline" },
];

const collection: SkillCollection = {
  id: "1",
  name: "Security and compliance",
  description: "Security skills.",
  skills: [{ id: "1", name: "Corporate coding standards" }],
};

const AGENTS_HELPER =
  "These agents can use every skill in this skill collection in every stage they run, unless a migration plan excludes it. This also updates each agent's skill collections.";
const MANAGED_BY_KONVEYOR =
  "Managed by Konveyor. Changes are reverted automatically.";

const nameInput = () => screen.getByRole("textbox", { name: "Name" });
const descriptionInput = () =>
  screen.getByRole("textbox", { name: "Description" });
const skillsInput = () => screen.getByRole("combobox", { name: "Skills" });
const agentsInput = () => screen.getByRole("combobox", { name: "Agents" });
/**
 * The Agents picker. Skills and Agents each have a "Current selections" list
 * and a "Clear input value" button, so queries are scoped to the picker: the
 * parent of its "Select agents" toggle button.
 */
const agentsPicker = () =>
  within(screen.getByRole("button", { name: "Select agents" }).parentElement!);
const agentChips = () =>
  agentsPicker().getByRole("list", { name: "Current selections" });
const chipRemoveButton = (name: string) =>
  agentsPicker().queryByRole("button", { name: `Remove ${name}` });

/** The edit notice: a warning Alert whose title is an h2. */
const usageWarning = (text: string) =>
  screen.findByRole("heading", { level: 2, name: new RegExp(text) });

const pickSkill = async (
  user: ReturnType<typeof userEvent.setup>,
  name: string
) => {
  await user.click(skillsInput());
  await user.click(await screen.findByText(name));
  await user.keyboard("{Escape}");
};

describe("SkillCollectionForm", () => {
  beforeEach(() => {
    stubAgentic(server, {
      skills,
      skillCollections: [collection],
      agents: [
        { id: "1", name: "Code Migrator", skillCollections: [{ id: "1" }] },
      ] as Agent[],
    });
    // These tests save nothing.
    recordAgenticWrites(server, "skillCollections", {});
  });

  it("refuses a name with no Latin letters or digits, such as a Japanese one", async () => {
    const user = userEvent.setup();
    render(<SkillCollectionForm collection={null} onClose={jest.fn()} />);
    // A valid skill selection, so only the name keeps Create disabled.
    await pickSkill(user, "Quarkus");
    await user.type(nameInput(), "移行スキル集");
    await user.tab();
    expect(
      await screen.findByText(
        "Name must include at least one Latin letter or digit (a-z or 0-9) to build its resource name."
      )
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create" })).toBeDisabled();
  });

  it("rejects a duplicate name and an over-long name", async () => {
    const user = userEvent.setup();
    render(<SkillCollectionForm collection={null} onClose={jest.fn()} />);
    // A valid skill selection, so only the name keeps Create disabled.
    await pickSkill(user, "Quarkus");
    await user.type(nameInput(), "security AND compliance");
    await user.type(descriptionInput(), "dup");
    // duplicateNameCheck is case-sensitive (upstream behaviour): exact match only
    await user.clear(nameInput());
    await user.type(nameInput(), "Security and compliance");
    expect(
      await screen.findByText(
        "A skill collection with this name already exists."
      )
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create" })).toBeDisabled();

    await user.clear(nameInput());
    await user.type(nameInput(), "x".repeat(121));
    expect(
      await screen.findByText("Name must be at most 120 characters.")
    ).toBeInTheDocument();
  });

  it("keeps the name on edit and asks for one on create", async () => {
    const { unmount } = render(
      <SkillCollectionForm collection={collection} onClose={jest.fn()} />
    );
    expect(nameInput()).toBeDisabled();
    expect(nameInput()).toHaveValue("Security and compliance");
    expect(nameInput()).toHaveAccessibleDescription(
      "Names cannot be changed after creation."
    );
    unmount();

    render(<SkillCollectionForm collection={null} onClose={jest.fn()} />);
    expect(nameInput()).toBeEnabled();
    expect(nameInput()).toHaveAccessibleDescription("");
    expect(
      screen.queryByText("Names cannot be changed after creation.")
    ).not.toBeInTheDocument();
  });

  it("titles the modal and warns on edit how many agents use the collection", async () => {
    render(
      <SkillCollectionModal
        isOpen
        formKey={1}
        collection={collection}
        onClose={jest.fn()}
      />
    );
    expect(
      screen.getByRole("heading", { name: "Edit skill collection" })
    ).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toHaveAccessibleDescription(
      "Agents that use this skill collection use all of its skills in every stage they run, unless a migration plan excludes them."
    );
    expect(
      await usageWarning("Used by 1 agent. Changes apply to it.")
    ).toBeInTheDocument();
  });

  it("says what agents get, unless a plan excludes it, with skill exclusions", async () => {
    render(
      <SkillCollectionModal
        isOpen
        formKey={1}
        collection={collection}
        onClose={jest.fn()}
      />
    );
    await waitFor(() => expect(agentsInput()).toBeEnabled());
    expect(screen.getByRole("dialog")).toHaveAccessibleDescription(
      "Agents that use this skill collection use all of its skills in every stage they run, unless a migration plan excludes them."
    );
    expect(agentsInput()).toHaveAccessibleDescription(AGENTS_HELPER);
  });

  it("says what agents get without plan exclusions where a plan cannot exclude a skill", async () => {
    withCapabilities({ skillExclusions: false });
    render(
      <SkillCollectionModal
        isOpen
        formKey={1}
        collection={collection}
        onClose={jest.fn()}
      />
    );
    await waitFor(() => expect(agentsInput()).toBeEnabled());
    expect(screen.getByRole("dialog")).toHaveAccessibleDescription(
      "Agents that use this skill collection use all of its skills in every stage they run."
    );
    expect(agentsInput()).toHaveAccessibleDescription(
      "These agents can use every skill in this skill collection in every stage they run. This also updates each agent's skill collections."
    );
  });

  it("counts the agents the Agents list leaves out in the edit warning", async () => {
    stubAgentic(server, {
      agents: [{ id: "2", name: "Test Runner" }] as Agent[],
    });
    // The Hub's whole Agents list, unfiltered: gitops-agent has no managed
    // label, so the Agents list does not show it, but the edit reaches it.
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
    render(
      <SkillCollectionModal
        isOpen
        formKey={1}
        collection={collection}
        onClose={jest.fn()}
      />
    );
    expect(
      await usageWarning("Used by 1 agent. Changes apply to it.")
    ).toBeInTheDocument();
  });

  it("has no warning on edit when no agent uses the collection", async () => {
    stubAgentic(server, {
      agents: [{ id: "2", name: "Test Runner" }] as Agent[],
    });
    render(
      <SkillCollectionModal
        isOpen
        formKey={1}
        collection={collection}
        onClose={jest.fn()}
      />
    );
    await waitFor(() => expect(agentsInput()).toBeEnabled());
    expect(screen.queryByText("Loading")).not.toBeInTheDocument();
    expect(screen.queryByText(/Used by/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Usage could not be checked/)).toBeNull();
  });

  it("never looks unused while the agents load or after they fail", async () => {
    stubAgenticError(server, "agents", 500);
    render(
      <SkillCollectionModal
        isOpen
        formKey={1}
        collection={collection}
        onClose={jest.fn()}
      />
    );
    expect(await screen.findByText("Loading")).toBeInTheDocument();
    expect(
      await screen.findByRole(
        "heading",
        {
          level: 2,
          name: /Usage could not be checked\. Changes apply to every agent that uses this collection\./,
        },
        { timeout: 5000 }
      )
    ).toBeInTheDocument();
    expect(screen.queryByText("Loading")).toBeNull();
    expect(screen.queryByText(/Used by/)).not.toBeInTheDocument();
  });

  it("titles the modal and has no warning when creating", async () => {
    render(
      <SkillCollectionModal
        isOpen
        formKey={1}
        collection={null}
        onClose={jest.fn()}
      />
    );
    expect(
      screen.getByRole("heading", { name: "Create skill collection" })
    ).toBeInTheDocument();
    await screen.findByRole("button", { name: "Create" });
    await waitFor(() => expect(agentsInput()).toBeEnabled());
    expect(screen.queryByText(/Used by/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Usage could not be checked/)).toBeNull();
    expect(screen.queryByText("Loading")).not.toBeInTheDocument();
  });

  it("keeps Save disabled until something changes", async () => {
    const user = userEvent.setup();
    render(<SkillCollectionForm collection={collection} onClose={jest.fn()} />);
    const save = screen.getByRole("button", { name: "Save" });
    // valid but untouched
    await waitFor(() => expect(save).toBeDisabled());
    await user.type(descriptionInput(), " More.");
    await waitFor(() => expect(save).toBeEnabled());
  });

  it("saves with no skill selected while the collection has a repository or image entry", async () => {
    const writes = recordAgenticWrites(server, "skillCollections", {
      update: defaultReply,
    });
    const user = userEvent.setup();
    const onClose = jest.fn();
    render(
      <SkillCollectionForm
        collection={{
          ...collection,
          sourceEntries: [
            {
              name: "rules",
              sourceType: "git",
              location: "https://github.com/org/skills",
            },
          ],
        }}
        onClose={onClose}
      />
    );

    expect(
      screen.getByText(
        "The collection also has rules, named by its repository or image. It is kept, and cannot be changed here."
      )
    ).toBeInTheDocument();
    const skillsPicker = within(
      screen.getByRole("button", { name: "Select skills" }).parentElement!
    );
    await user.click(
      await skillsPicker.findByRole("button", {
        name: "Remove Corporate coding standards",
      })
    );
    const save = screen.getByRole("button", { name: "Save" });
    await waitFor(() => expect(save).toBeEnabled());
    expect(screen.queryByText("Select at least one skill.")).toBeNull();
    fireEvent.submit(document.getElementById("skill-collection-form")!);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(writes.update).toEqual([
      expect.objectContaining({ id: "1", skills: [] }),
    ]);
  });

  it("hides the description and creates without one when descriptions are off", async () => {
    withCapabilities({ entityDescriptions: false });
    const writes = recordAgenticWrites(server, "skillCollections", {
      create: defaultReply,
    });
    const user = userEvent.setup();
    const onClose = jest.fn();
    render(<SkillCollectionForm collection={null} onClose={onClose} />);

    expect(
      screen.queryByRole("textbox", { name: "Description" })
    ).not.toBeInTheDocument();
    await user.type(nameInput(), "New collection");
    await pickSkill(user, "Quarkus");
    await user.tab();
    const create = screen.getByRole("button", { name: "Create" });
    await waitFor(() => expect(create).toBeEnabled());
    // jsdom does not submit through the footer button's `form` attribute.
    fireEvent.submit(document.getElementById("skill-collection-form")!);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(writes.create).toEqual([
      { name: "New collection", description: "", skills: [{ id: "2" }] },
    ]);
  });
});

describe("SkillCollectionForm agents", () => {
  // Code Migrator uses the collection; Test Runner does not; Platform agent
  // is operator-managed and uses it (locked); Operator agent is managed and
  // does not use it (cannot be added).
  const agents = [
    { id: "1", name: "Code Migrator", skillCollections: [{ id: "1" }] },
    { id: "2", name: "Test Runner", skillCollections: [] },
    {
      id: "3",
      name: "Platform agent",
      skillCollections: [{ id: "1" }],
      operatorManaged: true,
    },
    {
      id: "4",
      name: "Operator agent",
      skillCollections: [],
      operatorManaged: true,
    },
  ] as Agent[];
  let writes: AgenticWriteLog<"skillCollections">;
  /** Records the writes; only the `expected` operations succeed. */
  const recordWrites = (expected: AgenticWriteReplies<"skillCollections">) => {
    writes = recordAgenticWrites(server, "skillCollections", expected);
  };
  /** The created collection, as the API answers it: id 77. */
  const createdAs77 = (request: SkillCollectionRequest) =>
    ({ ...request, id: "77" }) as SkillCollection;

  beforeEach(() => {
    mockGrantedScopes.agents = true;
    stubAgentic(server, {
      skills,
      skillCollections: [collection],
      agents,
    });
    // No collection write is expected unless a test names it.
    recordWrites({});
  });

  const renderForm = (
    current: SkillCollection | null,
    notifications = createMockNotifications(),
    onClose = jest.fn()
  ) => {
    render(
      <NotificationsContext.Provider value={notifications}>
        <SkillCollectionForm collection={current} onClose={onClose} />
      </NotificationsContext.Provider>
    );
    return { notifications, onClose };
  };

  const submit = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.tab();
    const button = screen.getByRole("button", { name: /^(Save|Create)$/ });
    await waitFor(() => expect(button).toBeEnabled());
    // jsdom does not submit through the footer button's `form` attribute.
    fireEvent.submit(document.getElementById("skill-collection-form")!);
  };

  const pickAgent = async (
    user: ReturnType<typeof userEvent.setup>,
    name: string
  ) => {
    await user.click(agentsInput());
    await user.click(await screen.findByText(name));
    await user.keyboard("{Escape}");
  };

  it("has one Agents field, no sections, and starts from the agents that use it", async () => {
    render(
      <SkillCollectionModal
        isOpen
        formKey={1}
        collection={collection}
        onClose={jest.fn()}
      />
    );

    // Four fields: no FormSection groups.
    expect(screen.queryByText("General")).not.toBeInTheDocument();
    expect(screen.queryByText("Usage")).not.toBeInTheDocument();
    await waitFor(() => expect(agentsInput()).toBeEnabled());
    expect(agentsInput()).toHaveAccessibleDescription(
      `${AGENTS_HELPER} Platform agent is managed by Konveyor and cannot be removed here.`
    );
    expect(agentChips()).toHaveTextContent("Code Migrator");
    expect(agentChips()).toHaveTextContent("Platform agent");
    expect(agentChips()).not.toHaveTextContent("Test Runner");
    expect(screen.getByText(AGENTS_HELPER)).toBeInTheDocument();
    // The edit warning counts the saved agents, the managed one too.
    expect(
      await usageWarning("Used by 2 agents. Changes apply to them.")
    ).toBeInTheDocument();
  });

  it("locks managed agents that use it and cannot add other managed agents", async () => {
    const user = userEvent.setup();
    renderForm(collection);
    await waitFor(() => expect(agentsInput()).toBeEnabled());

    expect(
      screen.getByText(
        "Platform agent is managed by Konveyor and cannot be removed here."
      )
    ).toBeInTheDocument();
    expect(chipRemoveButton("Platform agent")).toBeNull();
    expect(chipRemoveButton("Code Migrator")).not.toBeNull();

    await user.click(agentsInput());
    // PatternFly renders checkbox options as menu items: no "option" role.
    const managed = await screen.findByRole("menuitem", {
      name: /Operator agent/,
    });
    expect(within(managed).getByRole("checkbox")).toHaveAttribute(
      "aria-disabled",
      "true"
    );
    expect(managed).toHaveTextContent(MANAGED_BY_KONVEYOR);
    await user.click(within(managed).getByText("Operator agent"));
    expect(agentChips()).not.toHaveTextContent("Operator agent");
  });

  it("names the managed agent and why it stays", async () => {
    stubAgentic(server, {
      agents: [agents[0], agents[2], agents[3]],
    });
    renderForm(collection);
    await waitFor(() => expect(agentsInput()).toBeEnabled());

    expect(
      screen.getByText(
        "Platform agent is managed by Konveyor and cannot be removed here."
      )
    ).toBeInTheDocument();
  });

  it("names every managed agent in one sentence", async () => {
    stubAgentic(server, {
      agents: [
        agents[2],
        {
          id: "5",
          name: "Release agent",
          skillCollections: [{ id: "1" }],
          operatorManaged: true,
        },
      ] as Agent[],
    });
    renderForm(collection);
    await waitFor(() => expect(agentsInput()).toBeEnabled());

    expect(
      screen.getByText(
        "Platform agent and Release agent are managed by Konveyor and cannot be removed here."
      )
    ).toBeInTheDocument();
  });

  it("keeps managed agents when the selection is cleared", async () => {
    recordWrites({ setAgents: defaultReply });
    const user = userEvent.setup();
    const { onClose } = renderForm(collection);
    await waitFor(() => expect(agentsInput()).toBeEnabled());

    await user.click(
      agentsPicker().getByRole("button", { name: "Clear input value" })
    );
    expect(agentChips()).toHaveTextContent("Platform agent");
    expect(agentChips()).not.toHaveTextContent("Code Migrator");
    await submit(user);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(writes.setAgents).toEqual([
      { collectionId: "1", agents: [{ id: "3" }] },
    ]);
  });

  it("sends nothing to the agents when they did not change", async () => {
    recordWrites({ update: defaultReply });
    const user = userEvent.setup();
    const { onClose, notifications } = renderForm(collection);
    await waitFor(() => expect(agentsInput()).toBeEnabled());

    await user.type(descriptionInput(), " More.");
    await submit(user);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(writes.setAgents).toEqual([]);
    expect(notifications.pushNotification).toHaveBeenCalledWith({
      title: "Skill collection updated",
      variant: "success",
    });
  });

  it("keeps Save off when the agents are back to their starting set", async () => {
    const user = userEvent.setup();
    renderForm(collection);
    await waitFor(() => expect(agentsInput()).toBeEnabled());
    const save = screen.getByRole("button", { name: "Save" });
    expect(save).toBeDisabled();

    await user.click(chipRemoveButton("Code Migrator")!);
    await waitFor(() => expect(save).toBeEnabled());
    // Added back, now last: the same set in another order.
    await pickAgent(user, "Code Migrator");
    await waitFor(() => expect(save).toBeDisabled());
  });

  it("sends the whole selected set after the collection when it changed", async () => {
    recordWrites({ setAgents: defaultReply });
    const user = userEvent.setup();
    const { onClose } = renderForm(collection);
    await waitFor(() => expect(agentsInput()).toBeEnabled());

    await pickAgent(user, "Test Runner");
    await user.click(chipRemoveButton("Code Migrator")!);
    await submit(user);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(writes.setAgents).toEqual([
      { collectionId: "1", agents: [{ id: "3" }, { id: "2" }] },
    ]);
  });

  it("does not rewrite the collection when only its agents changed", async () => {
    recordWrites({ setAgents: defaultReply });
    const user = userEvent.setup();
    const { onClose } = renderForm(collection);
    await waitFor(() => expect(agentsInput()).toBeEnabled());

    await pickAgent(user, "Test Runner");
    await submit(user);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(writes.update).toEqual([]);
    expect(writes.setAgents).toHaveLength(1);
  });

  it("adds a new collection to the selected agents with the created id", async () => {
    recordWrites({ create: createdAs77, setAgents: defaultReply });
    const user = userEvent.setup();
    const { onClose, notifications } = renderForm(null);
    await waitFor(() => expect(agentsInput()).toBeEnabled());

    await user.type(nameInput(), "New collection");
    await pickSkill(user, "Quarkus");
    await pickAgent(user, "Test Runner");
    await submit(user);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(writes.setAgents).toEqual([
      { collectionId: "77", agents: [{ id: "2" }] },
    ]);
    expect(notifications.pushNotification).toHaveBeenCalledWith({
      title: "Skill collection created",
      variant: "success",
    });
  });

  it("leaves an agent that already names the new collection as it is", async () => {
    // The operator's Platform agent still names a deleted collection "77".
    stubAgentic(server, {
      skills,
      skillCollections: [collection],
      agents: agents.map((agent) =>
        agent.id === "3"
          ? { ...agent, skillCollections: [{ id: "77" }] }
          : agent
      ) as Agent[],
    });
    recordWrites({ create: createdAs77, setAgents: defaultReply });
    const user = userEvent.setup();
    const { onClose } = renderForm(null);
    await waitFor(() => expect(agentsInput()).toBeEnabled());

    await user.type(nameInput(), "New collection");
    await user.click(
      document.querySelector<HTMLInputElement>(
        "#skill-collection-skills-select-input"
      )!
    );
    await user.click(await screen.findByText("Quarkus"));
    await user.keyboard("{Escape}");
    await pickAgent(user, "Test Runner");
    await submit(user);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    // Only Test Runner is written: the Platform agent keeps its reference.
    expect(writes.setAgents).toEqual([
      { collectionId: "77", agents: [{ id: "3" }, { id: "2" }] },
    ]);
  });

  it("keeps the chips and sends nothing without agent write access", async () => {
    mockGrantedScopes.agents = false;
    recordWrites({ update: defaultReply });
    const user = userEvent.setup();
    const { onClose } = renderForm(collection);

    expect(
      await screen.findByText(
        "You need permission to edit agents to change this field."
      )
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(agentChips()).toHaveTextContent("Code Migrator")
    );
    expect(agentsInput()).toBeDisabled();

    await user.type(descriptionInput(), " More.");
    await submit(user);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(writes.setAgents).toEqual([]);
  });

  it("is disabled while the agents load and says so when they fail", async () => {
    stubAgenticError(server, "agents", 403);
    renderForm(collection);

    // While loading the field never reads as "used by no agent".
    expect(agentsInput()).toBeDisabled();
    expect(screen.getByText("Loading agents.")).toBeInTheDocument();
    expect(
      await screen.findByText(
        "Agents could not be loaded. Saving leaves them unchanged."
      )
    ).toBeInTheDocument();
    expect(screen.queryByText("Loading agents.")).toBeNull();
    expect(agentsInput()).toBeDisabled();
  });

  describe("when the agents cannot be read", () => {
    const AGENTS_UNAVAILABLE =
      "Agents could not be loaded. Saving leaves them unchanged.";
    // What a screen reader hears: the helper's error status.
    const AGENTS_ERROR = `${AGENTS_UNAVAILABLE} : error status;`;

    /** The picker's error state: a danger toggle and an error helper. */
    const expectErrorState = () => {
      expect(
        document
          .querySelector('[data-ouia-component-id="skill-collection-agents"]')
          ?.closest(".pf-v6-c-menu-toggle")
      ).toHaveClass("pf-m-danger");
      expect(
        screen
          .getByText(AGENTS_UNAVAILABLE)
          .closest(".pf-v6-c-helper-text__item")
      ).toHaveClass("pf-m-error");
    };

    it("shows the picker's error state and saves the other fields with no Agent write", async () => {
      // A 403 is not retried.
      stubAgenticError(server, "agents", 403);
      recordWrites({ update: defaultReply });
      const user = userEvent.setup();
      const { onClose } = renderForm(collection);

      await waitFor(() =>
        expect(agentsInput()).toHaveAccessibleDescription(AGENTS_ERROR)
      );
      expectErrorState();
      expect(agentsInput()).toBeDisabled();

      await user.type(descriptionInput(), " More.");
      // The Hub answers again by Save: a save that sent no agents would now
      // take the collection off Code Migrator.
      stubAgentic(server, { agents: [agents[0], agents[1]] });
      expect(agentsInput()).toHaveAccessibleDescription(AGENTS_ERROR);
      await submit(user);

      await waitFor(() => expect(onClose).toHaveBeenCalled());
      expect(writes.update).toEqual([
        {
          id: "1",
          name: "Security and compliance",
          description: "Security skills. More.",
          skills: [{ id: "1" }],
        },
      ]);
      expect(writes.setAgents).toEqual([]);
    });

    it("creates with no Agent read or write", async () => {
      // It stays: a create that read the Agents would fail or warn.
      stubAgenticError(server, "agents", 403);
      recordWrites({ create: createdAs77 });
      const user = userEvent.setup();
      const { onClose, notifications } = renderForm(null);
      await waitFor(() =>
        expect(agentsInput()).toHaveAccessibleDescription(AGENTS_ERROR)
      );
      expectErrorState();

      await user.type(nameInput(), "New collection");
      await pickSkill(user, "Quarkus");
      await submit(user);

      await waitFor(() => expect(onClose).toHaveBeenCalled());
      expect(writes.create).toHaveLength(1);
      expect(writes.setAgents).toEqual([]);
      expect(notifications.pushNotification).toHaveBeenCalledTimes(1);
      expect(notifications.pushNotification).toHaveBeenCalledWith({
        title: "Skill collection created",
        variant: "success",
      });
    });
  });

  /** A response that waits until the test releases it. */
  const held = () => {
    let release: () => void = () => undefined;
    const released = new Promise<void>((resolve) => (release = resolve));
    return { released, release };
  };

  it("starts from a fresh read of the agents, not from the cache", async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    // The cache says no agent uses the collection; the server says two do.
    queryClient.setQueryData(
      agenticKeys.list("agents"),
      agents.map((agent) => ({ ...agent, skillCollections: [] }))
    );
    const answer = held();
    stubAgentic(server, {
      agents: async () => {
        await answer.released;
        return agents;
      },
    });
    render(
      <QueryClientProvider client={queryClient}>
        <SkillCollectionForm collection={collection} onClose={jest.fn()} />
      </QueryClientProvider>
    );

    expect(agentsInput()).toBeDisabled();
    expect(screen.getByText("Loading agents.")).toBeInTheDocument();
    answer.release();
    await waitFor(() => expect(agentsInput()).toBeEnabled());
    expect(agentChips()).toHaveTextContent("Code Migrator");
    expect(agentChips()).toHaveTextContent("Platform agent");
  });

  it("keeps the field and sends the agents when a later refetch fails", async () => {
    recordWrites({ setAgents: defaultReply });
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const user = userEvent.setup();
    const onClose = jest.fn();
    render(
      <QueryClientProvider client={queryClient}>
        <SkillCollectionForm collection={collection} onClose={onClose} />
      </QueryClientProvider>
    );
    await waitFor(() => expect(agentsInput()).toBeEnabled());

    stubAgenticError(server, "agents", 503);
    await act(() =>
      queryClient.invalidateQueries({ queryKey: agenticKeys.list("agents") })
    );
    await waitFor(() =>
      expect(
        queryClient.getQueryState(agenticKeys.list("agents"))?.status
      ).toBe("error")
    );
    expect(
      screen.queryByText(
        "Agents could not be loaded. Saving leaves them unchanged."
      )
    ).toBeNull();
    expect(screen.getByText(AGENTS_HELPER)).toBeInTheDocument();

    await pickAgent(user, "Test Runner");
    // On the Hub the write reads the Agents first (one PUT per changed
    // Agent), so it needs them back.
    stubAgentic(server, { agents });
    await submit(user);
    await waitFor(() =>
      expect(writes.setAgents).toEqual([
        {
          collectionId: "1",
          agents: [{ id: "1" }, { id: "3" }, { id: "2" }],
        },
      ])
    );
  });

  it("stays open on Escape and the close button while the two writes run", async () => {
    const answer = held();
    recordWrites({
      setAgents: async () => {
        await answer.released;
      },
    });
    const onClose = jest.fn();
    const user = userEvent.setup();
    render(
      <SkillCollectionModal
        isOpen
        formKey={1}
        collection={collection}
        onClose={onClose}
      />
    );
    await waitFor(() => expect(agentsInput()).toBeEnabled());

    await pickAgent(user, "Test Runner");
    await submit(user);

    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled()
    );
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    answer.release();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it("closes with a warning naming what was saved when the agents fail", async () => {
    recordWrites({
      setAgents: agenticError(
        409,
        "Test Runner is managed by Konveyor and cannot be changed here."
      ),
    });
    const user = userEvent.setup();
    const { onClose, notifications } = renderForm(collection);
    await waitFor(() => expect(agentsInput()).toBeEnabled());

    await pickAgent(user, "Test Runner");
    await submit(user);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(notifications.pushNotification).toHaveBeenCalledWith({
      title: "Some agent changes could not be saved",
      message:
        "The skill collection was saved. Test Runner is managed by Konveyor and cannot be changed here.",
      variant: "warning",
    });
    expect(notifications.pushNotification).not.toHaveBeenCalledWith(
      expect.objectContaining({ variant: "success" })
    );
  });

  it("stays open with focus on Save when the collection itself fails", async () => {
    recordWrites({ update: agenticError(500, "Failed.") });
    const user = userEvent.setup();
    const { onClose, notifications } = renderForm(collection);
    await waitFor(() => expect(agentsInput()).toBeEnabled());

    await user.type(descriptionInput(), " More.");
    await pickAgent(user, "Test Runner");
    await submit(user);

    await waitFor(() =>
      expect(notifications.pushNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Skill collection could not be updated",
          message: "Failed.",
          variant: "danger",
        })
      )
    );
    expect(onClose).not.toHaveBeenCalled();
    expect(writes.setAgents).toEqual([]);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Save" })).toHaveFocus()
    );
  });

  it("shows a taken name on the name field and keeps refusing it", async () => {
    recordWrites({
      create: agenticError(
        500,
        'skillcollections.agentic.konveyor.io "taken" already exists'
      ),
    });
    const user = userEvent.setup();
    const { onClose, notifications } = renderForm(null);
    await waitFor(() => expect(agentsInput()).toBeEnabled());

    await user.type(nameInput(), "taken");
    await pickSkill(user, "Quarkus");
    await pickAgent(user, "Test Runner");
    await submit(user);

    const duplicate = "A skill collection with this name already exists.";
    expect(await screen.findByText(duplicate)).toBeInTheDocument();
    expect(nameInput()).toHaveFocus();
    expect(nameInput()).toHaveAttribute("aria-invalid", "true");
    expect(notifications.pushNotification).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(writes.create).toHaveLength(1);
    expect(writes.setAgents).toEqual([]);

    // The Hub has the name: typing it again is refused before any request.
    await user.clear(nameInput());
    await user.type(nameInput(), "taken");
    expect(await screen.findByText(duplicate)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create" })).toBeDisabled();

    await user.type(nameInput(), " too");
    await waitFor(() =>
      expect(screen.queryByText(duplicate)).not.toBeInTheDocument()
    );
  });

  it("stays open with a danger toast and focus on Create when a create fails", async () => {
    recordWrites({ create: agenticError(500, "Failed.") });
    const user = userEvent.setup();
    const { onClose, notifications } = renderForm(null);
    await waitFor(() => expect(agentsInput()).toBeEnabled());

    await user.type(nameInput(), "New collection");
    await pickSkill(user, "Quarkus");
    await pickAgent(user, "Test Runner");
    await submit(user);

    await waitFor(() =>
      expect(notifications.pushNotification).toHaveBeenCalledWith({
        title: "Skill collection could not be created",
        message: "Failed.",
        variant: "danger",
      })
    );
    expect(onClose).not.toHaveBeenCalled();
    expect(writes.setAgents).toEqual([]);
    expect(
      screen.queryByText("A skill collection with this name already exists.")
    ).not.toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Create" })).toHaveFocus()
    );
  });
});
