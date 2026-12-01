import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import { rest } from "msw";

import { Agent, Skill, SkillCollection, SkillRequest } from "@app/agentic";
import { hub } from "@app/api/rest";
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
  stubAgenticPending,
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

import { SkillForm } from "./skill-form";
import { SkillModal } from "./skill-modal";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);

const mockGrantedScopes = { agents: true, collections: true };
jest.mock("@app/auth", () => {
  const scopes = jest.requireActual("@app/scopes");
  return {
    ...jest.requireActual("@app/auth"),
    useHasSomeScopes: (required: string[]) =>
      required === scopes.agenticAgentsWriteScopes
        ? mockGrantedScopes.agents
        : required === scopes.agenticSkillCollectionsWriteScopes
          ? mockGrantedScopes.collections
          : true,
  };
});

const skill: Skill = {
  id: "1",
  name: "Spring Boot to Quarkus migration",
  description: "Guidance.",
  sourceType: "inline",
  content: "# Spring Boot to Quarkus",
  associations: [
    { scope: "agent", resource: { id: "2", name: "Code Migrator" } },
    { scope: "targetProfile", resource: { id: 11, name: "Quarkus 3.x" } },
  ],
};

const collections: SkillCollection[] = [
  {
    id: "1",
    name: "Java modernization foundation",
    description: "",
    skills: [{ id: "1", name: skill.name }],
  },
];

const archetypes = [
  {
    id: 1,
    name: "Spring Boot Application",
    profiles: [{ id: 11, name: "Quarkus 3.x" }],
  },
  {
    id: 2,
    name: "Legacy Java Application",
    profiles: [{ id: 32, name: "Java 17 on RHEL" }],
  },
];

const HUB_SCOPE_PICKERS = ["Archetypes", "Target profiles", "Applications"];
const ATTACHMENTS_UNAVAILABLE =
  "Attachments could not be loaded. Saving leaves them unchanged.";

let writes: AgenticWriteLog<"skills">;
/** Records the skill writes; only the `expected` operations succeed. */
const recordWrites = (expected: AgenticWriteReplies<"skills">) => {
  writes = recordAgenticWrites(server, "skills", expected);
};
/** The created skill, as the API answers it: id 99. */
const createdAs99 = (request: SkillRequest) =>
  ({ ...request, id: "99" }) as Skill;

/** A picker's typeahead input, named by its field label. */
const picker = (label: string) => screen.getByRole("combobox", { name: label });

/**
 * A picker's chips. Every picker's chip list is named "Current selections",
 * so the app's ouia id on the list tells them apart.
 */
const chipsOf = (toggleId: string) =>
  screen
    .getAllByRole("list", { name: "Current selections" })
    .find(
      (list) =>
        list.getAttribute("data-ouia-component-id") === `${toggleId}-chip-group`
    );

/** Fills the fields a new inline skill needs. */
const fillNewSkill = async (
  user: ReturnType<typeof userEvent.setup>,
  name = "New migration skill"
) => {
  await user.type(screen.getByRole("textbox", { name: /^Name/ }), name);
  await user.type(screen.getByRole("textbox", { name: /^Content/ }), "# Do");
};

const submit = async (user: ReturnType<typeof userEvent.setup>) => {
  // Blur first: validation on blur briefly disables Save.
  await user.tab();
  const button = screen.getByRole("button", { name: /^(Save|Create)$/ });
  await waitFor(() => expect(button).toBeEnabled());
  // jsdom does not submit through the footer button's `form` attribute.
  expect(button).toHaveAttribute("form", "skill-form");
  fireEvent.submit(document.getElementById("skill-form")!);
};

const renderForm = (
  current: Skill | null,
  notifications = createMockNotifications(),
  onClose = jest.fn()
) => {
  render(
    <NotificationsContext.Provider value={notifications}>
      <SkillForm skill={current} onClose={onClose} />
    </NotificationsContext.Provider>
  );
  return { notifications, onClose };
};

beforeEach(() => {
  mockGrantedScopes.agents = true;
  mockGrantedScopes.collections = true;
  stubAgentic(server, {
    skills: [skill],
    skillCollections: collections,
    agents: [
      { id: "2", name: "Code Migrator" },
      { id: "3", name: "Test Runner" },
    ] as Agent[],
  });
  // No skill write is expected unless a test names it.
  recordWrites({});
  server.use(
    rest.get("/hub/archetypes", (_req, res, ctx) => res(ctx.json(archetypes))),
    rest.get(hub`/applications`, (_req, res, ctx) => res(ctx.json([])))
  );
});

describe("SkillModal", () => {
  it("creates with a description and the usage fields visible", async () => {
    render(<SkillModal isOpen formKey={1} skill={null} onClose={jest.fn()} />);

    const dialog = screen.getByRole("dialog", { name: "Create skill" });
    expect(dialog).toHaveAccessibleDescription(
      "A skill gives agents migration knowledge from inline Markdown, a Git repository or an OCI image."
    );
    expect(screen.getByText("General")).toBeInTheDocument();
    expect(screen.getByText("Usage")).toBeInTheDocument();
    for (const label of ["Agents", "Skill collections", ...HUB_SCOPE_PICKERS]) {
      expect(picker(label)).toBeVisible();
    }
    // Nothing to warn about on create.
    expect(screen.queryByRole("heading", { level: 2 })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create" })).toBeDisabled();
  });

  it("warns on edit and shows the associations with one chip per value", async () => {
    render(<SkillModal isOpen formKey={1} skill={skill} onClose={jest.fn()} />);

    expect(
      screen.getByRole("dialog", { name: "Edit skill" })
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("heading", {
        level: 2,
        name: /This skill is attached to 1 agent and 1 target profile, and is in 1 skill collection\. Changes apply everywhere it is attached\.$/,
      })
    ).toBeInTheDocument();
    expect(
      await screen.findByText("Quarkus 3.x (Spring Boot Application)")
    ).toBeInTheDocument();
    expect(
      within(chipsOf("skill-agents")!).getByText("Code Migrator")
    ).toBeInTheDocument();
  });

  it("counts the agents the Agents list leaves out in the edit warning", async () => {
    // The Hub's whole Agents list, unfiltered: gitops-agent has no managed
    // label, so the Agents list (and the skill's associations) leave it
    // out, but the edit reaches it.
    server.use(
      rest.get(`*${HUB_AGENTIC_PATHS.agents}`, (req, res, ctx) =>
        req.url.searchParams.has("filter")
          ? undefined
          : res(
              ctx.json([
                {
                  metadata: {
                    name: "2",
                    labels: { "konveyor.io/managed": "true" },
                  },
                  spec: {
                    displayName: "Code Migrator",
                    skillCards: [{ ref: "1" }],
                  },
                },
                {
                  metadata: { name: "gitops-agent" },
                  spec: { skillCards: [{ ref: "1" }] },
                },
                {
                  metadata: { name: "other-agent" },
                  spec: { skillCards: [{ ref: "2" }] },
                },
              ])
            )
      )
    );
    render(<SkillModal isOpen formKey={1} skill={skill} onClose={jest.fn()} />);

    expect(
      await screen.findByRole("heading", {
        level: 2,
        name: /This skill is attached to 2 agents and 1 target profile, and is in 1 skill collection\. Changes apply everywhere it is attached\.$/,
      })
    ).toBeInTheDocument();
    // The Agents field keeps to the Agents list.
    await waitFor(() =>
      expect(
        within(chipsOf("skill-agents")!).getByText("Code Migrator")
      ).toBeInTheDocument()
    );
    expect(screen.queryByText("gitops-agent")).not.toBeInTheDocument();
  });

  it("says usage is unchecked on edit when every agent cannot be read", async () => {
    server.use(
      rest.get(`*${HUB_AGENTIC_PATHS.agents}`, (req, res, ctx) =>
        req.url.searchParams.has("filter")
          ? undefined
          : res(ctx.status(403), ctx.json({ error: "Forbidden" }))
      )
    );
    render(<SkillModal isOpen formKey={1} skill={skill} onClose={jest.fn()} />);
    expect(
      await screen.findByRole("heading", {
        level: 2,
        name: /Usage could not be checked\. Changes apply everywhere this skill is attached\.$/,
      })
    ).toBeInTheDocument();
  });

  it.each([
    ["the attachments are unknown", { ...skill, associations: undefined }],
  ])("does not read the archetypes while %s", async (_, unknownSkill) => {
    const archetypeReads = jest.fn();
    server.use(
      rest.get("/hub/archetypes", (_req, res, ctx) => {
        archetypeReads();
        return res(ctx.json(archetypes));
      })
    );
    render(
      <SkillModal isOpen formKey={1} skill={unknownSkill} onClose={jest.fn()} />
    );

    await waitFor(() => expect(picker("Skill collections")).toBeEnabled());
    expect(picker("Archetypes")).toBeDisabled();
    expect(archetypeReads).not.toHaveBeenCalled();
  });

  it("reads the archetypes when the pickers are usable", async () => {
    const archetypeReads = jest.fn();
    server.use(
      rest.get("/hub/archetypes", (_req, res, ctx) => {
        archetypeReads();
        return res(ctx.json(archetypes));
      })
    );
    render(<SkillModal isOpen formKey={1} skill={null} onClose={jest.fn()} />);

    await waitFor(() => expect(archetypeReads).toHaveBeenCalled());
  });

  it("says usage is unchecked on edit while the attachments are unknown", async () => {
    render(
      <SkillModal
        isOpen
        formKey={1}
        skill={{ ...skill, associations: undefined }}
        onClose={jest.fn()}
      />
    );

    expect(
      await screen.findByRole("heading", {
        level: 2,
        name: /Usage could not be checked\. Changes apply everywhere this skill is attached\.$/,
      })
    ).toBeInTheDocument();
  });

  it("holds the edit warning's place while the collections load", async () => {
    stubAgenticPending(server, "skillCollections");
    render(<SkillModal isOpen formKey={1} skill={skill} onClose={jest.fn()} />);
    expect(await screen.findByText("Loading")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { level: 2 })).not.toBeInTheDocument();
  });

  it("says usage is unchecked on edit when the collections fail", async () => {
    stubAgenticError(server, "skillCollections", 403);
    render(<SkillModal isOpen formKey={1} skill={skill} onClose={jest.fn()} />);
    expect(
      await screen.findByRole("heading", {
        level: 2,
        name: /Usage could not be checked\./,
      })
    ).toBeInTheDocument();
  });
});

describe("SkillForm", () => {
  it("names the source type group by its label, with one toggle per type", () => {
    render(<SkillForm skill={null} onClose={jest.fn()} />);

    const group = screen.getByRole("group", { name: "Source type" });
    expect(
      within(group)
        .getAllByRole("button")
        .map((button) => button.textContent)
    ).toEqual(["Inline", "Git", "OCI image"]);
    expect(
      within(group).getByRole("button", { name: "Inline" })
    ).toHaveAttribute("aria-pressed", "true");
  });

  it("asks how agents use it, Available when needed by default", async () => {
    render(<SkillForm skill={null} onClose={jest.fn()} />);

    const group = screen.getByRole("radiogroup", {
      name: "How agents use it",
    });
    const available = within(group).getByRole("radio", {
      name: "Available when needed",
    });
    expect(available).toBeChecked();
    expect(available).toHaveAttribute("id", "skill-load-policy-skill");
    expect(
      within(group).getByText(
        "Agents see its name and description, and open it when it is relevant to the task. Best for knowledge about a technology or a kind of change."
      )
    ).toBeInTheDocument();
    expect(
      within(group).getByRole("radio", { name: "Always followed" })
    ).not.toBeChecked();
  });

  it("sends the load policy it changed to", async () => {
    recordWrites({ update: defaultReply });
    const user = userEvent.setup();
    const onClose = jest.fn();
    render(<SkillForm skill={skill} onClose={onClose} />);

    // Absent on the skill: the CRD default.
    expect(
      screen.getByRole("radio", { name: "Available when needed" })
    ).toBeChecked();
    await user.click(screen.getByRole("radio", { name: "Always followed" }));
    const save = screen.getByRole("button", { name: "Save" });
    await waitFor(() => expect(save).toBeEnabled());
    fireEvent.submit(document.getElementById("skill-form")!);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(writes.update[0].loadPolicy).toBe("rule");
  });

  it("starts from a rule's load policy on edit", async () => {
    render(
      <SkillForm skill={{ ...skill, loadPolicy: "rule" }} onClose={jest.fn()} />
    );

    expect(
      screen.getByRole("radio", { name: "Always followed" })
    ).toBeChecked();
  });

  it("says each attachment reaches every stage, with the exclusion only where it applies", () => {
    render(<SkillForm skill={null} onClose={jest.fn()} />);

    expect(picker("Archetypes")).toHaveAccessibleDescription(
      "Agents can use this skill in every stage when they migrate applications in these archetypes, unless a migration plan excludes it."
    );
    // A plan cannot exclude an application's own skill.
    expect(picker("Applications")).toHaveAccessibleDescription(
      "Agents can use this skill in every stage when they migrate these applications."
    );
  });

  it("says agents and skill collections reach every stage unless a plan excludes the skill", async () => {
    // On create: no collection is locked, so the helpers stand alone.
    render(<SkillForm skill={null} onClose={jest.fn()} />);

    await waitFor(() => expect(picker("Skill collections")).toBeEnabled());
    expect(picker("Agents")).toHaveAccessibleDescription(
      "These agents can use this skill in every stage they run, unless a migration plan excludes it. This also updates each agent's skills."
    );
    expect(picker("Skill collections")).toHaveAccessibleDescription(
      "Agents that use these skill collections use this skill in every stage they run, unless a migration plan excludes it. This also updates each skill collection's skills."
    );
  });

  it("names no plan exclusion for agents and skill collections where a plan cannot exclude a skill", async () => {
    withCapabilities({ skillExclusions: false });
    render(<SkillForm skill={null} onClose={jest.fn()} />);

    await waitFor(() => expect(picker("Skill collections")).toBeEnabled());
    expect(picker("Agents")).toHaveAccessibleDescription(
      "These agents can use this skill in every stage they run. This also updates each agent's skills."
    );
    expect(picker("Skill collections")).toHaveAccessibleDescription(
      "Agents that use these skill collections use this skill in every stage they run. This also updates each skill collection's skills."
    );
  });

  it("offers every target profile of every archetype", async () => {
    const user = userEvent.setup();
    render(<SkillForm skill={skill} onClose={jest.fn()} />);

    await screen.findByText("Quarkus 3.x (Spring Boot Application)");
    await user.click(picker("Target profiles"));
    expect(
      await screen.findByRole("menuitem", {
        name: /Java 17 on RHEL \(Legacy Java Application\)/,
      })
    ).toBeInTheDocument();
  });

  it("keeps the agents and sends them back without agent write access", async () => {
    mockGrantedScopes.agents = false;
    recordWrites({ update: defaultReply });
    const user = userEvent.setup();
    const onClose = jest.fn();
    render(<SkillForm skill={skill} onClose={onClose} />);

    expect(picker("Agents")).toHaveAccessibleDescription(
      "You need permission to edit agents to change this field."
    );
    // Disabled, and its chips stay visible.
    expect(picker("Agents")).toBeDisabled();
    expect(
      within(chipsOf("skill-agents")!).getByText("Code Migrator")
    ).toBeInTheDocument();

    await user.type(
      screen.getByRole("textbox", { name: "Description" }),
      " More."
    );
    await submit(user);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(writes.update[0].associations).toEqual([
      { scope: "agent", resource: { id: "2" } },
      { scope: "targetProfile", resource: { id: 11 } },
    ]);
  });

  describe("managed agents", () => {
    // Platform agent is operator-managed and has the skill (locked); Operator
    // agent is managed and does not (cannot be added).
    const withManagedAgent: Skill = {
      ...skill,
      associations: [
        { scope: "agent", resource: { id: "2", name: "Code Migrator" } },
        { scope: "agent", resource: { id: "4", name: "Platform agent" } },
      ],
    };
    const MANAGED_LOCKED =
      "Platform agent is managed by Konveyor and cannot be removed here.";

    beforeEach(() => {
      stubAgentic(server, {
        skills: [withManagedAgent],
        skillCollections: collections,
        agents: [
          { id: "2", name: "Code Migrator", skills: [{ id: "1" }] },
          {
            id: "4",
            name: "Platform agent",
            skills: [{ id: "1" }],
            operatorManaged: true,
          },
          {
            id: "5",
            name: "Operator agent",
            skills: [],
            operatorManaged: true,
          },
        ] as Agent[],
      });
    });

    const agentChips = () => chipsOf("skill-agents")!;
    const chipRemoveButton = (name: string) =>
      within(agentChips()).queryByRole("button", { name: `Remove ${name}` });

    it("locks the managed agents it is attached to and cannot add other managed agents", async () => {
      const user = userEvent.setup();
      render(<SkillForm skill={withManagedAgent} onClose={jest.fn()} />);

      await waitFor(() =>
        expect(picker("Agents")).toHaveAccessibleDescription(
          `These agents can use this skill in every stage they run, unless a migration plan excludes it. This also updates each agent's skills. ${MANAGED_LOCKED}`
        )
      );
      expect(chipRemoveButton("Platform agent")).toBeNull();
      expect(chipRemoveButton("Code Migrator")).not.toBeNull();

      await user.click(picker("Agents"));
      // PatternFly renders checkbox options as menu items: no "option" role.
      const managed = await screen.findByRole("menuitem", {
        name: /Operator agent/,
      });
      expect(within(managed).getByRole("checkbox")).toHaveAttribute(
        "aria-disabled",
        "true"
      );
      expect(managed).toHaveTextContent(
        "Managed by Konveyor. Changes are reverted automatically."
      );
      await user.click(within(managed).getByText("Operator agent"));
      expect(agentChips()).not.toHaveTextContent("Operator agent");

      // Nor does choosing the attached one again remove it.
      const attached = screen.getByRole("menuitem", {
        name: /Platform agent/,
      });
      await user.click(within(attached).getByText("Platform agent"));
      expect(agentChips()).toHaveTextContent("Platform agent");
    });

    it("keeps the managed agents when the selection is cleared", async () => {
      recordWrites({ update: defaultReply });
      const user = userEvent.setup();
      const { onClose, notifications } = renderForm(withManagedAgent);
      await waitFor(() =>
        expect(picker("Agents")).toHaveAccessibleDescription(
          expect.stringContaining(MANAGED_LOCKED)
        )
      );

      // Every picker with chips has a "Clear input value" button: the app's
      // ouia id names the agents one.
      const clear = screen
        .getAllByRole("button", { name: "Clear input value" })
        .find(
          (button) =>
            button.getAttribute("data-ouia-component-id") ===
            "skill-agents-clear-button"
        );
      await user.click(clear!);
      expect(agentChips()).toHaveTextContent("Platform agent");
      expect(agentChips()).not.toHaveTextContent("Code Migrator");
      await submit(user);

      // Only Code Migrator's skills change: the managed agent is not written.
      await waitFor(() => expect(onClose).toHaveBeenCalled());
      expect(writes.update[0].associations).toEqual([
        { scope: "agent", resource: { id: "4" } },
      ]);
      expect(notifications.pushNotification).not.toHaveBeenCalledWith(
        expect.objectContaining({ variant: "danger" })
      );
    });
  });

  it("shows only the agent and collection pickers and sends only agents without Hub-scope skills", async () => {
    withCapabilities({ hubScopeSkills: false });
    recordWrites({ update: defaultReply });
    const user = userEvent.setup();
    const onClose = jest.fn();
    // The skill has a target profile attachment the Hub would not store.
    render(<SkillForm skill={skill} onClose={onClose} />);

    expect(picker("Agents")).toBeInTheDocument();
    expect(picker("Skill collections")).toBeInTheDocument();
    for (const label of HUB_SCOPE_PICKERS) {
      expect(
        screen.queryByRole("combobox", { name: label })
      ).not.toBeInTheDocument();
    }

    await user.type(
      screen.getByRole("textbox", { name: "Description" }),
      " More."
    );
    // An agent change, so the save writes the associations (Agent PUTs).
    await user.click(picker("Agents"));
    await user.click(
      within(
        await screen.findByRole("menuitem", { name: /Test Runner/ })
      ).getByRole("checkbox")
    );
    await user.keyboard("{Escape}");
    await submit(user);

    // The target profile is not sent: a Hub without Hub-scope skills
    // refuses the save when the request carries one.
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(writes.update[0].associations).toEqual([
      { scope: "agent", resource: { id: "2" } },
      { scope: "agent", resource: { id: "3" } },
    ]);
  });

  it("creates with only agent attachments without Hub-scope skills", async () => {
    withCapabilities({ hubScopeSkills: false });
    // The default reply keeps the name the save gives the skill, which the
    // Agent PUTs name.
    recordWrites({ create: defaultReply });
    const user = userEvent.setup();
    const { onClose } = renderForm(null);

    await fillNewSkill(user);
    await user.click(picker("Agents"));
    await user.click(
      within(
        await screen.findByRole("menuitem", { name: /Test Runner/ })
      ).getByRole("checkbox")
    );
    await user.keyboard("{Escape}");
    await submit(user);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(writes.create[0].associations).toEqual([
      { scope: "agent", resource: { id: "3" } },
    ]);
  });

  it("leaves unknown attachments unchanged: the pickers are disabled and the update omits them", async () => {
    recordWrites({ update: defaultReply });
    const user = userEvent.setup();
    const onClose = jest.fn();
    render(
      <SkillForm
        skill={{ ...skill, associations: undefined }}
        onClose={onClose}
      />
    );

    for (const label of ["Agents", ...HUB_SCOPE_PICKERS]) {
      expect(picker(label)).toBeDisabled();
      expect(picker(label)).toHaveAccessibleDescription(
        ATTACHMENTS_UNAVAILABLE
      );
    }

    await user.type(
      screen.getByRole("textbox", { name: "Description" }),
      " More."
    );
    await submit(user);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(writes.update).toHaveLength(1);
    expect(writes.update[0].description).toBe("Guidance. More.");
    expect(writes.update[0]).not.toHaveProperty("associations");
  });

  describe("when the agents cannot be read", () => {
    const AGENTS_UNAVAILABLE =
      "Agents could not be loaded. Saving leaves them unchanged.";
    // What a screen reader hears: the helper's error status.
    const AGENTS_ERROR = `${AGENTS_UNAVAILABLE} : error status;`;
    const SAVED_WITH_AGENTS =
      "Attachments are saved with the agents, which could not be loaded. Saving leaves them unchanged.";

    /** The picker's error state: a danger toggle and an error helper. */
    const expectErrorState = (toggleId: string, message: string) => {
      expect(
        document
          .querySelector(`[data-ouia-component-id="${toggleId}"]`)
          ?.closest(".pf-v6-c-menu-toggle")
      ).toHaveClass("pf-m-danger");
      expect(
        screen.getByText(message).closest(".pf-v6-c-helper-text__item")
      ).toHaveClass("pf-m-error");
    };

    it("shows the picker's error state and saves the other fields with no Agent write", async () => {
      // A 403 is not retried.
      stubAgenticError(server, "agents", 403);
      recordWrites({ update: defaultReply });
      const user = userEvent.setup();
      const { onClose } = renderForm(skill);

      await waitFor(() =>
        expect(picker("Agents")).toHaveAccessibleDescription(AGENTS_ERROR)
      );
      expectErrorState("skill-agents", AGENTS_UNAVAILABLE);
      expect(picker("Agents")).toBeDisabled();
      expect(
        within(chipsOf("skill-agents")!).getByText("Code Migrator")
      ).toBeInTheDocument();
      // The Hub-scope attachments are saved with the agents.
      for (const label of HUB_SCOPE_PICKERS) {
        expect(picker(label)).toBeDisabled();
        expect(picker(label)).toHaveAccessibleDescription(SAVED_WITH_AGENTS);
      }

      await user.type(
        screen.getByRole("textbox", { name: "Description" }),
        " More."
      );
      // The Hub answers again by Save: a save that sent any agents would now
      // write them (Agent PUTs) and the attachments.
      stubAgentic(server, {
        agents: [
          { id: "2", name: "Code Migrator", skills: [{ id: "1" }] },
          { id: "3", name: "Test Runner", skills: [] },
        ] as Agent[],
      });
      expect(picker("Agents")).toHaveAccessibleDescription(AGENTS_ERROR);
      await submit(user);

      await waitFor(() => expect(onClose).toHaveBeenCalled());
      expect(writes.update).toHaveLength(1);
      expect(writes.update[0].description).toBe("Guidance. More.");
      expect(writes.update[0]).not.toHaveProperty("associations");
    });

    it("creates with no Agent read or write", async () => {
      // It stays: a create that read the Agents would fail.
      stubAgenticError(server, "agents", 403);
      recordWrites({ create: defaultReply });
      const user = userEvent.setup();
      const { onClose } = renderForm(null);
      await waitFor(() =>
        expect(picker("Agents")).toHaveAccessibleDescription(AGENTS_ERROR)
      );

      await fillNewSkill(user);
      await submit(user);

      await waitFor(() => expect(onClose).toHaveBeenCalled());
      expect(writes.create).toHaveLength(1);
      expect(writes.create[0]).not.toHaveProperty("associations");
    });

    it("sends the agents with the other fields once they are read", async () => {
      stubAgentic(server, {
        skills: [skill],
        skillCollections: collections,
        agents: [
          { id: "2", name: "Code Migrator", skills: [{ id: "1" }] },
          { id: "3", name: "Test Runner", skills: [] },
        ] as Agent[],
      });
      recordWrites({ update: defaultReply });
      const user = userEvent.setup();
      const { onClose } = renderForm(skill);
      await waitFor(() =>
        expect(picker("Agents")).toHaveAccessibleDescription(
          "These agents can use this skill in every stage they run, unless a migration plan excludes it. This also updates each agent's skills."
        )
      );
      expect(picker("Agents")).toBeEnabled();

      await user.type(
        screen.getByRole("textbox", { name: "Description" }),
        " More."
      );
      await submit(user);

      await waitFor(() => expect(onClose).toHaveBeenCalled());
      expect(writes.update[0].associations).toEqual([
        { scope: "agent", resource: { id: "2" } },
        { scope: "targetProfile", resource: { id: 11 } },
      ]);
    });

    it("keeps the picker and sends the agents when a later refetch fails", async () => {
      recordWrites({ update: defaultReply });
      const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false } },
      });
      const user = userEvent.setup();
      const onClose = jest.fn();
      render(
        <QueryClientProvider client={queryClient}>
          <SkillForm skill={skill} onClose={onClose} />
        </QueryClientProvider>
      );
      await waitFor(() =>
        expect(
          queryClient.getQueryState(agenticKeys.list("agents"))?.status
        ).toBe("success")
      );

      stubAgenticError(server, "agents", 403);
      await act(() =>
        queryClient.invalidateQueries({ queryKey: agenticKeys.list("agents") })
      );
      await waitFor(() =>
        expect(
          queryClient.getQueryState(agenticKeys.list("agents"))?.status
        ).toBe("error")
      );
      expect(screen.queryByText(AGENTS_UNAVAILABLE)).toBeNull();
      expect(picker("Agents")).toBeEnabled();

      await user.click(picker("Agents"));
      await user.click(
        within(
          await screen.findByRole("menuitem", { name: /Test Runner/ })
        ).getByRole("checkbox")
      );
      await user.keyboard("{Escape}");
      // The save reads the Agents (one PUT per changed Agent), so it needs
      // them back.
      stubAgentic(server, {
        agents: [
          { id: "2", name: "Code Migrator", skills: [{ id: "1" }] },
          { id: "3", name: "Test Runner", skills: [] },
        ] as Agent[],
      });
      await submit(user);

      await waitFor(() => expect(onClose).toHaveBeenCalled());
      expect(writes.update[0].associations).toEqual([
        { scope: "agent", resource: { id: "2" } },
        { scope: "agent", resource: { id: "3" } },
        { scope: "targetProfile", resource: { id: 11 } },
      ]);
    });
  });

  it("refuses a new name with no Latin letters or digits when the content does not name the skill", async () => {
    const user = userEvent.setup();
    renderForm(null);
    await fillNewSkill(user, "移行スキル");
    await user.tab();
    expect(
      await screen.findByText(
        "Name must include at least one Latin letter or digit (a-z or 0-9) to build its resource name."
      )
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create" })).toBeDisabled();
  });

  it("takes a Japanese name for inline content whose frontmatter names the skill", async () => {
    recordWrites({ create: createdAs99 });
    const user = userEvent.setup();
    const { onClose } = renderForm(null);
    await user.type(
      screen.getByRole("textbox", { name: /^Name/ }),
      "移行スキル"
    );
    await user.tab();
    expect(
      await screen.findByText(
        "Name must include at least one Latin letter or digit (a-z or 0-9) to build its resource name."
      )
    ).toBeInTheDocument();
    // The Hub names the skill after the frontmatter, so the rule lifts.
    fireEvent.change(screen.getByRole("textbox", { name: /^Content/ }), {
      target: {
        value: "---\nname: migration-skill\ndescription: Migrates.\n---\nDo",
      },
    });
    await waitFor(() =>
      expect(
        screen.queryByText(
          "Name must include at least one Latin letter or digit (a-z or 0-9) to build its resource name."
        )
      ).toBeNull()
    );
    await submit(user);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(writes.create[0]).toEqual(
      expect.objectContaining({ name: "移行スキル" })
    );
  });

  it("adds SKILL.md frontmatter with the name and description to content without one", async () => {
    recordWrites({ create: createdAs99 });
    const user = userEvent.setup();
    const { onClose } = renderForm(null);
    await fillNewSkill(user);
    await user.type(
      screen.getByRole("textbox", { name: /^Description/ }),
      "Moves code: step by step."
    );
    await submit(user);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    // The controller refuses inline content without frontmatter.
    expect(writes.create[0].content).toBe(
      '---\nname: "new-migration-skill"\ndescription: "Moves code: step by step."\n---\n\n# Do'
    );
  });

  it("adds the frontmatter on edit, named after the skill, described by its name without a description", async () => {
    recordWrites({ update: defaultReply });
    const user = userEvent.setup();
    const onClose = jest.fn();
    render(
      <SkillForm skill={{ ...skill, description: "" }} onClose={onClose} />
    );
    await user.type(screen.getByRole("textbox", { name: /^Content/ }), "!");
    await submit(user);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(writes.update[0].content).toBe(
      '---\nname: "1"\ndescription: "Spring Boot to Quarkus migration"\n---\n\n# Spring Boot to Quarkus!'
    );
  });

  it("writes a changed description into the frontmatter it wrote, and edits only the body", async () => {
    recordWrites({ update: defaultReply });
    const user = userEvent.setup();
    const onClose = jest.fn();
    render(
      <SkillForm
        skill={{
          ...skill,
          content:
            '---\nname: "1"\ndescription: "Guidance."\n---\n\n# Spring Boot to Quarkus',
        }}
        onClose={onClose}
      />
    );
    expect(screen.getByRole("textbox", { name: /^Content/ })).toHaveValue(
      "# Spring Boot to Quarkus"
    );
    const description = screen.getByRole("textbox", { name: /^Description/ });
    await user.clear(description);
    await user.type(description, "Upgrades Spring Boot 2 to 3.");
    await submit(user);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    // Agents read the frontmatter description to decide when to load it.
    expect(writes.update[0].content).toBe(
      '---\nname: "1"\ndescription: "Upgrades Spring Boot 2 to 3."\n---\n\n# Spring Boot to Quarkus'
    );
  });

  it("lets Save fix a skill that is not Ready for want of frontmatter, without an edit", async () => {
    recordWrites({ update: defaultReply });
    const user = userEvent.setup();
    const onClose = jest.fn();
    const reason =
      "inline content is not a valid skill: no YAML frontmatter: file does not start with ---";
    render(
      <SkillForm
        skill={{ ...skill, readiness: { ready: false, message: reason } }}
        onClose={onClose}
      />
    );
    expect(
      screen.getByRole("heading", { level: 2, name: /This skill is not ready/ })
    ).toBeInTheDocument();
    expect(screen.getByText(reason)).toBeInTheDocument();
    expect(
      screen.getByText(
        "Its content has no SKILL.md frontmatter, which the Hub requires. Save adds it from the name and description."
      )
    ).toBeInTheDocument();

    await submit(user);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(writes.update[0].content).toBe(
      '---\nname: "1"\ndescription: "Guidance."\n---\n\n# Spring Boot to Quarkus'
    );
  });

  it("says why a skill is not Ready, and keeps Save for a change when a save would not fix it", async () => {
    const reason = 'git source: repository "https://example.com/x" not found';
    render(
      <SkillForm
        skill={{
          ...skill,
          content:
            '---\nname: "1"\ndescription: "Guidance."\n---\n\n# Spring Boot to Quarkus',
          readiness: { ready: false, message: reason },
        }}
        onClose={jest.fn()}
      />
    );
    expect(
      screen.getByRole("heading", { level: 2, name: /This skill is not ready/ })
    ).toBeInTheDocument();
    expect(screen.getByText(reason)).toBeInTheDocument();
    expect(
      screen.getByText("Agents that use it cannot run until it is fixed.")
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  });

  it("keeps frontmatter the user wrote in the content, as it is", async () => {
    recordWrites({ update: defaultReply });
    const user = userEvent.setup();
    const onClose = jest.fn();
    const content =
      '---\nname: "1"\ndescription: "Guidance."\nlicense: Apache-2.0\n---\n\n# Spring Boot to Quarkus';
    render(<SkillForm skill={{ ...skill, content }} onClose={onClose} />);
    expect(screen.getByRole("textbox", { name: /^Content/ })).toHaveValue(
      content
    );
    await user.type(
      screen.getByRole("textbox", { name: /^Description/ }),
      " More."
    );
    await submit(user);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(writes.update[0].content).toBe(content);
  });

  it("takes a description up to the SKILL.md limit, and shows why a longer stored one holds Save", async () => {
    const user = userEvent.setup();
    const { unmount } = render(
      <SkillForm
        skill={{ ...skill, description: "d".repeat(1000) }}
        onClose={jest.fn()}
      />
    );
    await user.type(screen.getByRole("textbox", { name: /^Content/ }), "!");
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Save" })).toBeEnabled()
    );
    unmount();

    render(
      <SkillForm
        skill={{ ...skill, description: "d".repeat(1025) }}
        onClose={jest.fn()}
      />
    );
    expect(
      await screen.findByText("Description must be at most 1024 characters.")
    ).toBeInTheDocument();
    await user.type(screen.getByRole("textbox", { name: /^Content/ }), "!");
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  });

  it("refuses frontmatter the Hub would refuse, with the first reason on the content", async () => {
    const user = userEvent.setup();
    renderForm(null);
    await user.type(
      screen.getByRole("textbox", { name: /^Name/ }),
      "New migration skill"
    );
    const content = screen.getByRole("textbox", { name: /^Content/ });
    fireEvent.change(content, {
      target: { value: "---\nname: new-migration-skill\n---\n# Do" },
    });
    await user.tab();
    await waitFor(() =>
      expect(content).toHaveAccessibleDescription(
        expect.stringContaining(
          "Frontmatter needs a description: it is the only thing the agent uses to decide whether to load this skill."
        )
      )
    );
    expect(screen.getByRole("button", { name: "Create" })).toBeDisabled();

    fireEvent.change(content, {
      target: { value: "---\nname: Not A Name\ndescription: d\n---\n# Do" },
    });
    await waitFor(() =>
      expect(content).toHaveAccessibleDescription(
        expect.stringContaining(
          'Name "Not A Name" must be lowercase letters, digits and single hyphens'
        )
      )
    );
    expect(screen.getByRole("button", { name: "Create" })).toBeDisabled();
  });

  it("shows a taken name on the name field and keeps refusing it", async () => {
    recordWrites({
      create: agenticError(
        500,
        'skillcards.agentic.konveyor.io "x" already exists'
      ),
    });
    const user = userEvent.setup();
    const { notifications, onClose } = renderForm(null);

    // Content without frontmatter: the Hub names the skill after the name.
    await fillNewSkill(user, "Taken skill");
    await submit(user);

    const name = screen.getByRole("textbox", { name: /^Name/ });
    expect(
      await screen.findByText("A skill with this name already exists.")
    ).toBeInTheDocument();
    await waitFor(() => expect(name).toHaveFocus());
    expect(writes.create).toHaveLength(1);
    expect(onClose).not.toHaveBeenCalled();
    expect(notifications.pushNotification).not.toHaveBeenCalledWith(
      expect.objectContaining({ variant: "danger" })
    );

    // Typed again, the name is still refused.
    await user.clear(name);
    await user.type(name, "Taken skill");
    await user.tab();
    expect(
      await screen.findByText("A skill with this name already exists.")
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Create" })).toBeDisabled()
    );
  });

  it("shows a taken frontmatter name on the content field, not on the name", async () => {
    recordWrites({
      create: agenticError(
        500,
        'skillcards.agentic.konveyor.io "taken-skill" already exists'
      ),
    });
    const user = userEvent.setup();
    const { notifications, onClose } = renderForm(null);

    const name = screen.getByRole("textbox", { name: /^Name/ });
    const content = screen.getByRole("textbox", { name: /^Content/ });
    await user.type(name, "New migration skill");
    await user.click(content);
    // The Hub names the skill after this frontmatter name.
    await user.paste(
      "---\nname: taken-skill\ndescription: Migrates.\n---\n# Do"
    );
    await submit(user);

    await waitFor(() =>
      expect(content).toHaveAccessibleDescription(
        expect.stringContaining(
          "A skill with this frontmatter name already exists."
        )
      )
    );
    await waitFor(() => expect(content).toHaveFocus());
    expect(writes.create).toHaveLength(1);
    expect(onClose).not.toHaveBeenCalled();
    expect(notifications.pushNotification).not.toHaveBeenCalledWith(
      expect.objectContaining({ variant: "danger" })
    );

    // The name is not the taken one: typed again, it is accepted.
    await user.clear(name);
    await user.type(name, "New migration skill");
    await user.tab();
    await waitFor(() =>
      expect(name).not.toHaveAccessibleDescription(
        expect.stringContaining("already exists")
      )
    );
    expect(
      screen.queryByText("A skill with this name already exists.")
    ).not.toBeInTheDocument();
  });

  it("shows a field the Hub refused on that field, with the Hub's explanation", async () => {
    recordWrites({
      create: agenticError(
        500,
        'skillcards.agentic.konveyor.io "new-migration-skill" is invalid: spec.inline: Too long: may not be more than 65536 bytes'
      ),
    });
    const user = userEvent.setup();
    const { notifications, onClose } = renderForm(null);

    await fillNewSkill(user);
    await submit(user);

    const content = screen.getByRole("textbox", { name: /^Content/ });
    await waitFor(() =>
      expect(content).toHaveAccessibleDescription(
        expect.stringContaining("may not be more than 65536 bytes")
      )
    );
    await waitFor(() => expect(content).toHaveFocus());
    expect(writes.create).toHaveLength(1);
    expect(onClose).not.toHaveBeenCalled();
    expect(notifications.pushNotification).not.toHaveBeenCalledWith(
      expect.objectContaining({ variant: "danger" })
    );
  });

  it("shows any other create failure as a toast and focuses Create", async () => {
    recordWrites({ create: agenticError(500) });
    const user = userEvent.setup();
    const { notifications, onClose } = renderForm(null);

    await fillNewSkill(user);
    await submit(user);

    await waitFor(() =>
      expect(notifications.pushNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Skill could not be created",
          variant: "danger",
        })
      )
    );
    expect(onClose).not.toHaveBeenCalled();
    expect(
      screen.queryByText("A skill with this name already exists.")
    ).not.toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Create" })).toHaveFocus()
    );
  });
});

describe("SkillForm Git source", () => {
  const gitSkill: Skill = {
    id: "1",
    name: "Spring Boot to Quarkus migration",
    description: "Guidance.",
    sourceType: "git",
    repoUrl: "https://github.com/org/skills",
    associations: [
      { scope: "agent", resource: { id: "2", name: "Code Migrator" } },
    ],
  };

  const branchField = () => screen.getByRole("textbox", { name: "Branch" });

  it("leaves Branch empty for the default branch and sends no branch", async () => {
    recordWrites({ create: createdAs99 });
    const user = userEvent.setup();
    const { onClose } = renderForm(null);

    await user.type(
      screen.getByRole("textbox", { name: /^Name/ }),
      "Repository skill"
    );
    await user.click(screen.getByRole("button", { name: "Git" }));
    expect(branchField()).toHaveValue("");
    expect(branchField()).toHaveAccessibleDescription(
      "A branch, tag or commit. Leave empty to use the repository's default branch."
    );
    await user.type(
      screen.getByRole("textbox", { name: /^Repository URL/ }),
      "https://github.com/org/skills"
    );
    await submit(user);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(writes.create[0]).toEqual(
      expect.objectContaining({
        sourceType: "git",
        repoUrl: "https://github.com/org/skills",
      })
    );
    expect(writes.create[0]).not.toHaveProperty("repoBranch");
  });

  it("keeps a stored empty branch empty when only the agents change", async () => {
    recordWrites({ update: defaultReply });
    const user = userEvent.setup();
    const { onClose } = renderForm(gitSkill);
    expect(branchField()).toHaveValue("");

    await user.click(picker("Agents"));
    await user.click(
      within(
        await screen.findByRole("menuitem", { name: /Test Runner/ })
      ).getByRole("checkbox")
    );
    await user.keyboard("{Escape}");
    await submit(user);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(writes.update[0]).toEqual(
      expect.objectContaining({
        sourceType: "git",
        repoUrl: "https://github.com/org/skills",
      })
    );
    expect(writes.update[0]).not.toHaveProperty("repoBranch");
  });

  it("shows a stored branch as it is and sends it back", async () => {
    recordWrites({ update: defaultReply });
    const user = userEvent.setup();
    const { onClose } = renderForm({ ...gitSkill, repoBranch: "develop" });
    expect(branchField()).toHaveValue("develop");

    await user.type(
      screen.getByRole("textbox", { name: "Description" }),
      " More."
    );
    await submit(user);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(writes.update[0].repoBranch).toBe("develop");
  });

  it("asks for the directory of the skill, empty for the repository root", async () => {
    recordWrites({ create: createdAs99 });
    const user = userEvent.setup();
    const { onClose } = renderForm(null);

    await user.type(
      screen.getByRole("textbox", { name: /^Name/ }),
      "Repository skill"
    );
    await user.click(screen.getByRole("button", { name: "Git" }));
    const path = screen.getByRole("textbox", { name: "Path" });
    expect(path).toHaveValue("");
    expect(path).toHaveAccessibleDescription(
      "The directory that holds the skill's SKILL.md, when it is not the repository root. Required when the repository holds several skills."
    );
    await user.type(
      screen.getByRole("textbox", { name: /^Repository URL/ }),
      "https://github.com/org/skills"
    );
    await user.type(path, "skills/quarkus");
    await submit(user);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(writes.create[0].repoPath).toBe("skills/quarkus");
  });

  it("refuses an ssh URL and says the repository must be public", async () => {
    const user = userEvent.setup();
    renderForm(null);

    await user.type(
      screen.getByRole("textbox", { name: /^Name/ }),
      "Repository skill"
    );
    await user.click(screen.getByRole("button", { name: "Git" }));
    const url = screen.getByRole("textbox", { name: /^Repository URL/ });
    expect(url).toHaveAccessibleDescription(
      "For example, https://github.com/org/repo. The repository must be public: skills are cloned without credentials."
    );
    for (const ssh of [
      "git@github.com:org/skills.git",
      "ssh://git@github.com/org/skills.git",
      "git://github.com/org/skills.git",
    ]) {
      await user.clear(url);
      await user.paste(ssh);
      await waitFor(() =>
        expect(
          screen.getByText(
            "Enter the http or https URL of a public Git repository."
          )
        ).toBeInTheDocument()
      );
      expect(screen.getByRole("button", { name: "Create" })).toBeDisabled();
    }

    await user.clear(url);
    await user.paste("http://git.example.com/org/skills");
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Create" })).toBeEnabled()
    );
  });

  it("says at once why a stored ssh URL cannot be saved", async () => {
    renderForm({ ...gitSkill, repoUrl: "git@github.com:org/skills.git" });

    expect(
      await screen.findByText(
        "Enter the http or https URL of a public Git repository."
      )
    ).toBeInTheDocument();
  });

  it("sends no branch once the user clears it", async () => {
    recordWrites({ update: defaultReply });
    const user = userEvent.setup();
    const { onClose } = renderForm({ ...gitSkill, repoBranch: "develop" });
    await waitFor(() => expect(picker("Agents")).toBeEnabled());

    await user.clear(branchField());
    await submit(user);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(writes.update[0]).not.toHaveProperty("repoBranch");
  });
});

describe("SkillForm OCI source", () => {
  const imageSkill: Skill = {
    id: "1",
    name: "Java EE to Quarkus",
    description: "Guidance.",
    sourceType: "oci",
    imageRef: "quay.io/konveyor/skills:latest",
    repoPath: "javaee-to-quarkus",
    associations: [],
  };

  const pathField = () => screen.getByRole("textbox", { name: "Path" });

  it("asks for the skill's directory in the image and sends it", async () => {
    recordWrites({ create: createdAs99 });
    const user = userEvent.setup();
    const { onClose } = renderForm(null);

    await user.type(
      screen.getByRole("textbox", { name: /^Name/ }),
      "Image skill"
    );
    await user.click(screen.getByRole("button", { name: "OCI image" }));
    expect(pathField()).toHaveValue("");
    expect(pathField()).toHaveAccessibleDescription(
      "The directory that holds the skill's SKILL.md, when it is not the image root. Required when the image holds several skills."
    );
    await user.type(
      screen.getByRole("textbox", { name: /^Image reference/ }),
      "quay.io/konveyor/skills:latest"
    );
    await user.type(pathField(), "plan");
    await submit(user);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(writes.create[0]).toEqual(
      expect.objectContaining({
        sourceType: "oci",
        imageRef: "quay.io/konveyor/skills:latest",
        repoPath: "plan",
      })
    );
  });

  it("shows a stored directory and sends the one it changed to", async () => {
    recordWrites({ update: defaultReply });
    const user = userEvent.setup();
    const { onClose } = renderForm(imageSkill);
    expect(pathField()).toHaveValue("javaee-to-quarkus");

    await user.clear(pathField());
    await user.type(pathField(), "plan");
    await submit(user);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(writes.update[0].repoPath).toBe("plan");
  });
});

describe("SkillForm skill collections", () => {
  // Skill 1 is the only member of collection 1 (locked), one of two members
  // of collection 2, not in 3; collection 4 is operator-managed.
  const memberships: SkillCollection[] = [
    {
      id: "1",
      name: "Java modernization foundation",
      description: "",
      skills: [{ id: "1", name: skill.name }],
    },
    {
      id: "2",
      name: "OpenShift delivery checks",
      description: "",
      skills: [
        { id: "1", name: skill.name },
        { id: "5", name: "OpenShift deployment" },
      ],
    },
    {
      id: "3",
      name: "Platform deployment pack",
      description: "",
      skills: [{ id: "7", name: "Containerization" }],
    },
    {
      id: "4",
      name: "Managed pack",
      description: "",
      skills: [{ id: "9", name: "Operator skill" }],
      operatorManaged: true,
    },
  ];
  beforeEach(() => {
    stubAgentic(server, { skillCollections: memberships });
  });

  const collectionsInput = () => picker("Skill collections");
  const collectionChips = () => chipsOf("skill-skill-collections");
  // A checkbox select's options are menu items, each with its checkbox.
  const collectionOption = (name: string) =>
    screen.findByRole("menuitem", { name: new RegExp(name) });
  const checkboxOf = (option: HTMLElement) =>
    within(option).getByRole("checkbox");
  /** Opens the collections menu, toggles each named option and closes it. */
  const toggleCollections = async (
    user: ReturnType<typeof userEvent.setup>,
    ...names: string[]
  ) => {
    await user.click(collectionsInput());
    for (const name of names) {
      await user.click(checkboxOf(await collectionOption(name)));
    }
    await user.keyboard("{Escape}");
  };

  it("starts from the collections that contain the skill, after the agents", async () => {
    renderForm(skill);

    await waitFor(() => expect(collectionsInput()).toBeEnabled());
    expect(collectionChips()).toHaveTextContent(
      "Java modernization foundation"
    );
    expect(collectionChips()).toHaveTextContent("OpenShift delivery checks");
    expect(collectionChips()).not.toHaveTextContent("Platform deployment pack");
    // Named by its label (not "Type to filter") and described by its helper.
    expect(collectionsInput()).toHaveAccessibleDescription(
      "Agents that use these skill collections use this skill in every stage they run, unless a migration plan excludes it. This also updates each skill collection's skills. Java modernization foundation keeps this skill: a skill collection needs at least one skill."
    );
    expect(
      screen
        .getAllByRole("combobox")
        .map((input) => input.getAttribute("aria-label"))
    ).toEqual([
      "Agents",
      "Skill collections",
      "Archetypes",
      "Target profiles",
      "Applications",
    ]);
  });

  it("locks the collection the skill is the only member of, and managed ones", async () => {
    const user = userEvent.setup();
    renderForm(skill);
    await waitFor(() => expect(collectionsInput()).toBeEnabled());

    // The locked chip is named with its reason without opening the menu;
    // the managed collection the skill is not in is not mentioned.
    expect(
      screen.getByText(
        "Java modernization foundation keeps this skill: a skill collection needs at least one skill."
      )
    ).toBeInTheDocument();
    expect(screen.queryByText(/cannot be removed here/)).toBeNull();
    // One remove button: OpenShift delivery checks. The only-member chip has none.
    const chips = within(collectionChips()!);
    expect(
      chips.getByText("Java modernization foundation")
    ).toBeInTheDocument();
    expect(
      chips.queryByRole("button", {
        name: "Remove Java modernization foundation",
      })
    ).not.toBeInTheDocument();
    expect(
      chips.getByRole("button", { name: "Remove OpenShift delivery checks" })
    ).toBeInTheDocument();

    await user.click(collectionsInput());
    const onlySkill = await collectionOption("Java modernization foundation");
    expect(checkboxOf(onlySkill)).toHaveAttribute("aria-disabled", "true");
    expect(
      within(onlySkill).getByText(
        "This skill is the only one in this skill collection. A skill collection needs at least one skill."
      )
    ).toBeInTheDocument();
    const managed = await collectionOption("Managed pack");
    expect(checkboxOf(managed)).toHaveAttribute("aria-disabled", "true");
    expect(
      within(managed).getByText(
        "Managed by Konveyor. Changes are reverted automatically."
      )
    ).toBeInTheDocument();
    expect(
      checkboxOf(await collectionOption("Platform deployment pack"))
    ).not.toHaveAttribute("aria-disabled", "true");

    await user.click(within(managed).getByText("Managed pack"));
    expect(collectionChips()).not.toHaveTextContent("Managed pack");
  });

  it("cannot add the skill to a collection whose skills come from an image", async () => {
    stubAgentic(server, {
      skillCollections: [
        ...memberships,
        {
          id: "6",
          name: "Konveyor bundle",
          description: "",
          skills: [{ id: "8", name: "bundle-plan" }],
          image: "quay.io/konveyor/skills:latest",
        },
      ],
    });
    const user = userEvent.setup();
    renderForm(skill);
    await waitFor(() => expect(collectionsInput()).toBeEnabled());

    await user.click(collectionsInput());
    const bundle = await collectionOption("Konveyor bundle");
    expect(checkboxOf(bundle)).toHaveAttribute("aria-disabled", "true");
    expect(
      within(bundle).getByText("Its skills come from an image.")
    ).toBeInTheDocument();
    await user.click(within(bundle).getByText("Konveyor bundle"));
    expect(collectionChips()).not.toHaveTextContent("Konveyor bundle");
  });

  it("lets the skill leave a collection that also names a repository or image", async () => {
    stubAgentic(server, {
      skillCollections: [
        {
          ...memberships[0],
          sourceEntries: [
            {
              name: "rules",
              sourceType: "git",
              location: "https://github.com/org/skills",
            },
          ],
        },
      ],
    });
    renderForm(skill);
    await waitFor(() => expect(collectionsInput()).toBeEnabled());

    expect(
      within(collectionChips()!).getByRole("button", {
        name: "Remove Java modernization foundation",
      })
    ).toBeInTheDocument();
    expect(screen.queryByText(/keeps this skill/)).toBeNull();
  });

  it("names the locked collections once per reason", async () => {
    stubAgentic(server, {
      skillCollections: [
        ...memberships.slice(0, 3),
        {
          ...memberships[3],
          skills: [...memberships[3].skills, { id: "1", name: skill.name }],
        },
        {
          id: "5",
          name: "Quarkus essentials",
          description: "",
          skills: [{ id: "1", name: skill.name }],
        },
      ],
    });
    renderForm(skill);
    await waitFor(() => expect(collectionsInput()).toBeEnabled());

    expect(
      screen.getByText(
        "Java modernization foundation and Quarkus essentials keep this skill: a skill collection needs at least one skill."
      )
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Managed pack is managed by Konveyor and cannot be removed here."
      )
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Remove Managed pack" })
    ).not.toBeInTheDocument();
  });

  it("sends nothing to the collections when they did not change", async () => {
    recordWrites({ update: defaultReply });
    const user = userEvent.setup();
    const { onClose, notifications } = renderForm(skill);
    await waitFor(() => expect(collectionsInput()).toBeEnabled());

    await user.type(
      screen.getByRole("textbox", { name: "Description" }),
      " More."
    );
    await submit(user);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(writes.update).toHaveLength(1);
    expect(writes.setCollections).toEqual([]);
    expect(notifications.pushNotification).toHaveBeenCalledWith({
      title: "Skill updated",
      variant: "success",
    });
  });

  it("keeps Save off when the collections are back to their starting set", async () => {
    // Skill 1 in two collections that can both lose it.
    stubAgentic(server, {
      skillCollections: [
        memberships[1],
        {
          ...memberships[2],
          skills: [...memberships[2].skills, { id: "1", name: skill.name }],
        },
      ],
    });
    const user = userEvent.setup();
    renderForm(skill);
    await waitFor(() => expect(collectionsInput()).toBeEnabled());
    const save = screen.getByRole("button", { name: "Save" });
    expect(save).toBeDisabled();

    await user.click(
      within(collectionChips()!).getByRole("button", {
        name: "Remove OpenShift delivery checks",
      })
    );
    await waitFor(() => expect(save).toBeEnabled());
    // Added back, now last: the same set in another order.
    await toggleCollections(user, "OpenShift delivery checks");
    await waitFor(() => expect(save).toBeDisabled());
  });

  it("sends the whole selected set after the skill when it changed", async () => {
    recordWrites({ update: defaultReply, setCollections: defaultReply });
    const user = userEvent.setup();
    const { onClose } = renderForm(skill);
    await waitFor(() => expect(collectionsInput()).toBeEnabled());

    await user.type(
      screen.getByRole("textbox", { name: "Description" }),
      " More."
    );
    await user.click(collectionsInput());
    await user.click(
      checkboxOf(await collectionOption("Platform deployment pack"))
    );
    await user.click(
      within(collectionChips()!).getByRole("button", {
        name: "Remove OpenShift delivery checks",
      })
    );
    await user.keyboard("{Escape}");
    await submit(user);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(writes.update).toHaveLength(1);
    expect(writes.setCollections).toEqual([
      { skillId: "1", collections: [{ id: "1" }, { id: "3" }] },
    ]);
  });

  it("does not rewrite the skill when only its collections changed", async () => {
    recordWrites({ setCollections: defaultReply });
    const user = userEvent.setup();
    const { onClose, notifications } = renderForm(skill);
    await waitFor(() => expect(collectionsInput()).toBeEnabled());

    await toggleCollections(user, "Platform deployment pack");
    await submit(user);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(writes.update).toEqual([]);
    expect(writes.setCollections).toEqual([
      {
        skillId: "1",
        collections: [{ id: "1" }, { id: "2" }, { id: "3" }],
      },
    ]);
    expect(notifications.pushNotification).toHaveBeenCalledWith({
      title: "Skill updated",
      variant: "success",
    });
  });

  it("keeps locked collections when the selection is cleared", async () => {
    recordWrites({ setCollections: defaultReply });
    const user = userEvent.setup();
    const { onClose } = renderForm(skill);
    await waitFor(() => expect(collectionsInput()).toBeEnabled());

    // Every picker with chips has a "Clear input value" button: the app's
    // ouia id names the collections one.
    const clear = screen
      .getAllByRole("button", { name: "Clear input value" })
      .find(
        (button) =>
          button.getAttribute("data-ouia-component-id") ===
          "skill-skill-collections-clear-button"
      );
    await user.click(clear!);
    expect(collectionChips()).toHaveTextContent(
      "Java modernization foundation"
    );
    expect(collectionChips()).not.toHaveTextContent(
      "OpenShift delivery checks"
    );
    await submit(user);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(writes.setCollections).toEqual([
      { skillId: "1", collections: [{ id: "1" }] },
    ]);
  });

  it("adds a new skill to the selected collections with the created id", async () => {
    recordWrites({ create: createdAs99, setCollections: defaultReply });
    const user = userEvent.setup();
    const { onClose, notifications } = renderForm(null);
    await waitFor(() => expect(collectionsInput()).toBeEnabled());

    await fillNewSkill(user);
    await toggleCollections(user, "Platform deployment pack");
    await submit(user);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(writes.setCollections).toEqual([
      { skillId: "99", collections: [{ id: "3" }] },
    ]);
    expect(notifications.pushNotification).toHaveBeenCalledWith({
      title: "Skill created",
      variant: "success",
    });
  });

  it("keeps the chips and sends nothing without collection write access", async () => {
    mockGrantedScopes.collections = false;
    recordWrites({ update: defaultReply });
    const user = userEvent.setup();
    const { onClose } = renderForm(skill);

    expect(
      await screen.findByText(
        "You need permission to edit skill collections to change this field."
      )
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(collectionChips()).toHaveTextContent("OpenShift delivery checks")
    );
    expect(collectionsInput()).toBeDisabled();
    // Read-only: no locked lines either.
    expect(screen.queryByText(/keeps this skill/)).toBeNull();

    await user.type(
      screen.getByRole("textbox", { name: "Description" }),
      " More."
    );
    await submit(user);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(writes.setCollections).toEqual([]);
  });

  it("is disabled while the collections load and says so when they fail", async () => {
    stubAgenticError(server, "skillCollections", 403);
    renderForm(skill);

    // While loading the field never reads as "in no collection".
    expect(collectionsInput()).toBeDisabled();
    expect(collectionsInput()).toHaveAccessibleDescription(
      "Loading skill collections."
    );
    expect(
      await screen.findByText(
        "Skill collections could not be loaded. Saving leaves them unchanged."
      )
    ).toBeInTheDocument();
    expect(screen.queryByText("Loading skill collections.")).toBeNull();
    expect(collectionsInput()).toBeDisabled();
  });

  /** A response that waits until the test releases it. */
  const held = () => {
    let release: () => void = () => undefined;
    const released = new Promise<void>((resolve) => (release = resolve));
    return { released, release };
  };

  it("starts from a fresh read of the collections, not from the cache", async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    // The cache says the skill is in no collection; the server says two.
    queryClient.setQueryData(
      agenticKeys.list("skillCollections"),
      memberships.map((collection) => ({ ...collection, skills: [] }))
    );
    const answer = held();
    stubAgentic(server, {
      skillCollections: async () => {
        await answer.released;
        return memberships;
      },
    });
    render(
      <QueryClientProvider client={queryClient}>
        <SkillForm skill={skill} onClose={jest.fn()} />
      </QueryClientProvider>
    );

    expect(collectionsInput()).toBeDisabled();
    expect(screen.getByText("Loading skill collections.")).toBeInTheDocument();
    answer.release();
    await waitFor(() => expect(collectionsInput()).toBeEnabled());
    expect(collectionChips()).toHaveTextContent(
      "Java modernization foundation"
    );
    expect(collectionChips()).toHaveTextContent("OpenShift delivery checks");
  });

  it("keeps the field and sends the memberships when a later refetch fails", async () => {
    recordWrites({ setCollections: defaultReply });
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const user = userEvent.setup();
    const onClose = jest.fn();
    render(
      <QueryClientProvider client={queryClient}>
        <SkillForm skill={skill} onClose={onClose} />
      </QueryClientProvider>
    );
    await waitFor(() => expect(collectionsInput()).toBeEnabled());

    stubAgenticError(server, "skillCollections", 503);
    await act(() =>
      queryClient.invalidateQueries({
        queryKey: agenticKeys.list("skillCollections"),
      })
    );
    await waitFor(() =>
      expect(
        queryClient.getQueryState(agenticKeys.list("skillCollections"))?.status
      ).toBe("error")
    );
    expect(screen.queryByText(/Saving leaves them unchanged/)).toBeNull();
    expect(
      screen.getByText(
        "Agents that use these skill collections use this skill in every stage they run, unless a migration plan excludes it. This also updates each skill collection's skills."
      )
    ).toBeInTheDocument();

    await toggleCollections(user, "Platform deployment pack");
    // On the Hub the write reads the collections first (one PUT per changed
    // collection), so it needs them back.
    stubAgentic(server, { skillCollections: memberships });
    await submit(user);
    await waitFor(() =>
      expect(writes.setCollections).toEqual([
        {
          skillId: "1",
          collections: [{ id: "1" }, { id: "2" }, { id: "3" }],
        },
      ])
    );
  });

  it("stays open on Escape while the two writes run", async () => {
    const answer = held();
    recordWrites({
      update: defaultReply,
      setCollections: async () => {
        await answer.released;
      },
    });
    const onClose = jest.fn();
    const user = userEvent.setup();
    render(<SkillModal isOpen formKey={1} skill={skill} onClose={onClose} />);
    await waitFor(() => expect(collectionsInput()).toBeEnabled());

    await user.type(
      screen.getByRole("textbox", { name: "Description" }),
      " More."
    );
    await toggleCollections(user, "Platform deployment pack");
    await submit(user);

    await waitFor(() => expect(writes.update).toHaveLength(1));
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    answer.release();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it("closes with a warning naming what was saved when the collections fail", async () => {
    recordWrites({
      update: defaultReply,
      setCollections: agenticError(
        409,
        "Managed pack is managed by Konveyor and cannot be changed here."
      ),
    });
    const user = userEvent.setup();
    const { onClose, notifications } = renderForm(skill);
    await waitFor(() => expect(collectionsInput()).toBeEnabled());

    await user.type(
      screen.getByRole("textbox", { name: "Description" }),
      " More."
    );
    await toggleCollections(user, "Platform deployment pack");
    await submit(user);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(writes.update).toHaveLength(1);
    expect(notifications.pushNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Some skill collection changes could not be saved",
        message:
          "The skill was saved. Managed pack is managed by Konveyor and cannot be changed here.",
        variant: "warning",
      })
    );
    expect(notifications.pushNotification).not.toHaveBeenCalledWith(
      expect.objectContaining({ variant: "success" })
    );
  });

  it("stays open and sends nothing else when the skill itself fails", async () => {
    recordWrites({ update: agenticError(500) });
    const user = userEvent.setup();
    const { onClose, notifications } = renderForm(skill);
    await waitFor(() => expect(collectionsInput()).toBeEnabled());

    await user.type(
      screen.getByRole("textbox", { name: "Description" }),
      " More."
    );
    await toggleCollections(user, "Platform deployment pack");
    await submit(user);

    await waitFor(() =>
      expect(notifications.pushNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Skill could not be updated",
          variant: "danger",
        })
      )
    );
    expect(onClose).not.toHaveBeenCalled();
    expect(writes.setCollections).toEqual([]);
    // Focus stays in the dialog, on the button that retries.
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Save" })).toHaveFocus()
    );
  });
});
