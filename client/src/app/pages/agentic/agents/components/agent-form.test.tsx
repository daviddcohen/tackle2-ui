import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";

import { Agent, ModelProjection, Skill, SkillCollection } from "@app/agentic";
import { NotificationsContext } from "@app/components/NotificationsContext";
import {
  AgenticError,
  agenticError,
  defaultReply,
  recordAgenticWrites,
  stubAgentic,
} from "@app/test-config/agentic-stubs";
import { withCapabilities } from "@app/test-config/capabilities";
import {
  act,
  createMockNotifications,
  render,
  screen,
  waitFor,
  within,
} from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import { AgentForm } from "./agent-form";

const agent: Agent = {
  id: "1",
  name: "Migration Agent",
  description: "Migrates applications.",
  model: { id: "1", name: "Approved Model" },
  skills: [{ id: "1", name: "First Skill" }],
  prompt: "Migrate the application.",
  capabilities: [],
  parameters: [],
};

const models: ModelProjection[] = [
  {
    id: "1",
    name: "Approved Model",
    provider: { id: "1", name: "Provider" },
    model: "model-id",
    verificationStatus: "verified",
    isOrganizationDefault: true,
  },
];

const skills: Skill[] = [
  {
    id: "1",
    name: "First Skill",
    description: "First Skill description.",
    sourceType: "inline",
  },
  {
    id: "2",
    name: "Second Skill",
    description: "Second Skill description.",
    sourceType: "git",
  },
];

const skillCollections: SkillCollection[] = [
  {
    id: "1",
    name: "Java foundation",
    description: "Common Java Skills.",
    skills: [{ id: "1", name: "First Skill" }],
  },
];

const saveButton = () => screen.getByRole("button", { name: "actions.save" });
const textbox = (name: string) => screen.getByRole("textbox", { name });
const field = (name: string) => screen.findByRole("textbox", { name });
const addParameter = () =>
  screen.getByRole("button", { name: "agentic.agent.addParameter" });
/** One text input of a parameter row. */
const parameter = (column: string, row = 0) =>
  screen.getAllByRole("textbox", { name: `agentic.agent.parameter${column}` })[
    row
  ];

/** Opens the form, with `notifications` in place of the app's. */
const renderForm = (shown: Agent | null) => {
  const notifications = createMockNotifications();
  const onClose = jest.fn();
  render(
    <NotificationsContext.Provider value={notifications}>
      <MemoryRouter>
        <AgentForm agent={shown} onClose={onClose} />
      </MemoryRouter>
    </NotificationsContext.Provider>
  );
  return { notifications, onClose };
};

/** Presses the button once it is on: leaving a field checks it first. */
const press = async (button: HTMLElement) => {
  await userEvent.click(document.body);
  await waitFor(() => expect(button).toBeEnabled());
  await userEvent.click(button);
};

/** Picks (or clears) options of the Skills or Skill collections field. */
const pick = async (name: string, options: string[]) => {
  await userEvent.click(await screen.findByRole("combobox", { name }));
  for (const option of options) {
    await userEvent.click(
      within(await screen.findByRole("menu")).getByText(option)
    );
  }
  await userEvent.keyboard("{Escape}");
};

const refs = (list?: { id: string }[]) => list?.map(({ id }) => id);

describe("AgentForm", () => {
  beforeEach(() => {
    stubAgentic(server, { agents: [agent], models, skills, skillCollections });
  });

  /** The updates sent from now on, each answered `reply`. */
  const recordUpdates = (
    reply: typeof defaultReply | AgenticError = defaultReply
  ) => recordAgenticWrites(server, "agents", { update: reply }).update;

  it("saves the fields, skills and collections it shows", async () => {
    const updates = recordUpdates();
    renderForm(agent);
    // Typed twice, sent once.
    await userEvent.type(
      await field("agentic.agent.capabilities"),
      "Java{Enter}Quarkus{Enter}Java"
    );
    await pick("agentic.agent.skills", ["First Skill", "Second Skill"]);
    await pick("agentic.agent.skillCollections", ["Java foundation"]);
    await press(saveButton());
    await waitFor(() => expect(updates).toHaveLength(1));
    expect(updates[0]).toMatchObject({
      name: "Migration Agent",
      description: "Migrates applications.",
      capabilities: ["Java", "Quarkus"],
      prompt: "Migrate the application.",
    });
    expect(refs(updates[0].skills)).toEqual(["2"]);
    expect(refs(updates[0].skillCollections)).toEqual(["1"]);
  });

  it("refuses a parameter with an invalid name, a repeated name or a default of the wrong type", async () => {
    renderForm(agent);
    await field("agentic.agent.personaPrompt");
    await userEvent.click(addParameter());
    await userEvent.type(parameter("Name"), "target-version");
    expect(
      await screen.findByText("agentic.agent.validation.parameterNamePattern")
    ).toBeInTheDocument();
    expect(saveButton()).toBeDisabled();

    await userEvent.clear(parameter("Name"));
    await userEvent.type(parameter("Name"), "p1");
    await userEvent.click(addParameter());
    await userEvent.type(parameter("Name", 1), "P1");
    expect(
      await screen.findByText("agentic.agent.validation.parameterNameDuplicate")
    ).toBeInTheDocument();
    expect(saveButton()).toBeDisabled();

    await userEvent.type(parameter("Name", 1), "b");
    await userEvent.selectOptions(
      screen.getAllByRole("combobox", {
        name: "agentic.agent.parameterType",
      })[1],
      "number"
    );
    await userEvent.type(parameter("Default", 1), "many");
    expect(
      await screen.findByText("agentic.agent.validation.parameterDefaultType")
    ).toBeInTheDocument();
    expect(saveButton()).toBeDisabled();

    await userEvent.clear(parameter("Default", 1));
    await userEvent.type(parameter("Default", 1), "42");
    await waitFor(() => expect(saveButton()).toBeEnabled());
  });

  it("keeps the focus in the parameters when one is removed", async () => {
    renderForm(agent);
    await field("agentic.agent.personaPrompt");
    await userEvent.click(addParameter());
    await userEvent.click(
      screen.getByRole("button", { name: "agentic.agent.removeParameter" })
    );
    expect(addParameter()).toHaveFocus();
  });

  it("marks a parameter required, which has no default until unticked", async () => {
    const java = { name: "java", type: "string" as const, description: "" };
    const stored = { ...agent, parameters: [{ ...java, defaultValue: "17" }] };
    stubAgentic(server, { agents: [stored] });
    const updates = recordUpdates();
    renderForm(stored);
    const required = await screen.findByRole("checkbox", {
      name: "agentic.agent.parameterRequired",
    });
    await userEvent.click(required);
    expect(parameter("Default")).toHaveValue("");
    expect(parameter("Default")).toBeDisabled();
    await userEvent.click(required);
    expect(parameter("Default")).toHaveValue("17");

    await userEvent.click(required);
    await press(saveButton());
    await waitFor(() => expect(updates).toHaveLength(1));
    expect(updates[0].parameters).toEqual([{ ...java, required: true }]);
  });

  it("refuses a prompt that names a parameter the agent does not have", async () => {
    const undeclared = "agentic.agent.validation.promptUndeclaredParameter";
    renderForm({ ...agent, prompt: "Migrate to $(agent.target)" });
    // Said on open: Save is never off without a reason.
    expect(await screen.findByText(undeclared)).toBeInTheDocument();
    expect(saveButton()).toBeDisabled();

    await userEvent.click(addParameter());
    await userEvent.type(parameter("Name"), "target");
    await waitFor(() => expect(screen.queryByText(undeclared)).toBeNull());
    await waitFor(() => expect(saveButton()).toBeEnabled());

    await userEvent.type(parameter("Name"), "_version");
    expect(await screen.findByText(undeclared)).toBeInTheDocument();
    expect(saveButton()).toBeDisabled();
  });

  it("without `entityDescriptions` and `agentCapabilities`, keeps the name read-only and hides the description and the capabilities", async () => {
    withCapabilities({ entityDescriptions: false, agentCapabilities: false });
    renderForm(agent);
    const name = await field("terms.name");
    expect(name).toHaveValue("Migration Agent");
    expect(name).toBeDisabled();
    expect(name).toHaveAccessibleDescription("agentic.common.nameReadOnly");
    for (const missing of ["terms.description", "agentic.agent.capabilities"]) {
      expect(screen.queryByRole("textbox", { name: missing })).toBeNull();
    }
  });

  it("renames an agent, but not to a name another one has", async () => {
    stubAgentic(server, {
      agents: [agent, { ...agent, id: "2", name: "Build validator" }],
    });
    const updates = recordUpdates();
    renderForm(agent);
    const name = await field("terms.name");
    await userEvent.clear(name);
    // Both names give the resource build-validator.
    await userEvent.type(name, "build-VALIDATOR");
    expect(
      await screen.findByText("agentic.agent.validation.nameDuplicate")
    ).toBeInTheDocument();
    expect(saveButton()).toBeDisabled();

    await userEvent.clear(name);
    // Its own name in other letters is not taken.
    await userEvent.type(name, " MIGRATION agent ");
    await press(saveButton());
    await waitFor(() => expect(updates).toHaveLength(1));
    expect(updates[0]).toMatchObject({ id: "1", name: "MIGRATION agent" });
  });

  it("creates once, and shows a name the Hub says is taken on Name", async () => {
    let answer: (error: AgenticError) => void = () => {};
    const { create } = recordAgenticWrites(server, "agents", {
      create: () => new Promise((resolve) => (answer = resolve)),
    });
    renderForm(null);
    const name = await field("terms.name");
    await userEvent.type(name, "Taken agent");
    const button = screen.getByRole("button", { name: "actions.create" });
    await press(button);
    await waitFor(() => expect(create).toHaveLength(1));
    // Not disabled, which would lose the focus.
    expect(button).toBeEnabled();
    expect(button).toHaveAttribute("aria-disabled", "true");
    answer(
      agenticError(500, 'agents.konveyor.io "taken-agent" already exists')
    );
    expect(
      await screen.findByText("agentic.agent.validation.nameDuplicate")
    ).toBeInTheDocument();
    expect(name).toHaveFocus();
    // The same create is not sent again.
    expect(button).toBeDisabled();
  });

  it("shows the Hub's refusal of the parameters on them, and opens their group", async () => {
    recordUpdates(
      agenticError(
        500,
        'agents.konveyor.io "migration-agent" is invalid: spec.params: Too many: 2: must have at most 1 items'
      )
    );
    const { onClose } = renderForm({
      ...agent,
      parameters: [{ name: "target", type: "string", description: "" }],
    });
    await userEvent.type(await field("agentic.agent.capabilities"), "Java");
    const group = screen.getByRole("button", {
      name: /agentic\.agent\.parameters/,
    });
    await userEvent.click(group);
    expect(group).toHaveAttribute("aria-expanded", "false");
    await press(saveButton());
    expect(
      await screen.findByText("must have at most 1 items")
    ).toBeInTheDocument();
    expect(group).toHaveAttribute("aria-expanded", "true");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("keeps the form open and what was typed when a save is refused", async () => {
    const message = "Token (jti=4) not-valid: Token expired.";
    recordUpdates(agenticError(401, message));
    const { notifications, onClose } = renderForm(agent);
    const prompt = await field("agentic.agent.personaPrompt");
    await userEvent.type(prompt, " Keep the tests.");
    await press(saveButton());
    await waitFor(() =>
      expect(notifications.pushNotification).toHaveBeenCalledWith({
        title: "agentic.agent.updateFailed",
        message,
        variant: "danger",
      })
    );
    expect(onClose).not.toHaveBeenCalled();
    expect(prompt).toHaveValue("Migrate the application. Keep the tests.");
    expect(saveButton()).toBeEnabled();
  });

  it("keeps the agent's skills when the skills cannot be read", async () => {
    stubAgentic(server, {
      skills: agenticError(403),
      skillCollections: agenticError(403),
    });
    const updates = recordUpdates();
    renderForm(agent);
    for (const reason of [
      "agentic.agent.testAddedSkillsUnavailable",
      "agentic.skill.skillCollectionsUnavailable",
    ]) {
      expect(await screen.findByText(reason)).toBeInTheDocument();
    }
    await userEvent.type(textbox("agentic.agent.personaPrompt"), " Test it.");
    await press(saveButton());
    await waitFor(() => expect(updates).toHaveLength(1));
    expect(refs(updates[0].skills)).toEqual(["1"]);
  });

  it("saves the user's changes over what another user saved meanwhile", async () => {
    const updates = recordUpdates();
    renderForm(agent);
    await userEvent.type(
      await field("agentic.agent.personaPrompt"),
      " Test it."
    );
    await pick("agentic.agent.skills", ["Second Skill"]);
    const theirs = {
      description: "New.",
      skillCollections: [{ id: "1", name: "Java foundation" }],
      parameters: [
        { name: "target", type: "string" as const, description: "" },
      ],
    };
    stubAgentic(server, {
      agents: [
        {
          ...agent,
          ...theirs,
          skills: [...agent.skills, { id: "4", name: "Fourth Skill" }],
        },
      ],
    });
    await press(saveButton());
    await waitFor(() => expect(updates).toHaveLength(1));
    expect(updates[0]).toMatchObject({
      description: "New.",
      prompt: "Migrate the application. Test it.",
      parameters: theirs.parameters,
    });
    expect(refs(updates[0].skills)).toEqual(["1", "4", "2"]);
    expect(refs(updates[0].skillCollections)).toEqual(["1"]);
  });

  describe("Model", () => {
    afterEach(() => jest.useRealTimers());

    const useModels = (...statuses: ModelProjection["verificationStatus"][]) =>
      stubAgentic(server, {
        // The last one is the default.
        models: statuses.map((verificationStatus, index) => ({
          ...models[0],
          id: String(index + 1),
          verificationStatus,
          isOrganizationDefault: index === statuses.length - 1,
        })),
      });
    const modelInput = () =>
      screen.getByRole("combobox", { name: "terms.model" });

    it("offers the models agents can use, with the default picked until the user picks one", async () => {
      jest.useFakeTimers({ advanceTimers: true });
      // notVerified: the Hub does not probe its provider.
      useModels("notVerified", "pending", "unreachable", "verified");
      renderForm(null);
      await waitFor(() =>
        expect(modelInput()).toHaveValue("agentic.agent.modelOption")
      );
      await userEvent.click(modelInput());
      const options = await screen.findAllByRole("option");
      expect(options).toHaveLength(2);
      expect(options[1]).toHaveTextContent("agentic.agent.modelDefault");
      expect(options[1]).toHaveAttribute("aria-selected", "true");

      await userEvent.click(options[0]);
      // Another default arrives while the form is open.
      useModels(
        "notVerified",
        "pending",
        "unreachable",
        "verified",
        "verified"
      );
      for (let second = 0; second < 10; second++) {
        await act(() => jest.advanceTimersByTimeAsync(1_000));
      }
      await userEvent.click(modelInput());
      const laterOptions = await screen.findAllByRole("option");
      expect(laterOptions).toHaveLength(3);
      expect(laterOptions[0]).toHaveAttribute("aria-selected", "true");
    });

    it("says why there is none to pick", async () => {
      useModels("unreachable", "pending");
      renderForm(null);
      // Not while the models load.
      expect(screen.queryByText("agentic.agent.noUsableModels")).toBeNull();
      expect(
        await screen.findByText("agentic.agent.noUsableModels")
      ).toBeInTheDocument();
      expect(modelInput()).toBeDisabled();
    });

    it("warns that agents cannot use the agent's model", async () => {
      useModels("unreachable", "verified");
      renderForm(agent);
      expect(
        await screen.findByText("agentic.agent.modelNotVerifiedHelp")
      ).toBeInTheDocument();
      expect(modelInput()).toHaveValue("agentic.agent.modelOption");
    });

    it("says on open why an agent with no model cannot be saved", async () => {
      renderForm({ ...agent, model: { id: "", name: "" } });
      expect(
        await screen.findByText("agentic.agent.validation.modelRequired")
      ).toBeInTheDocument();
      expect(saveButton()).toBeDisabled();
    });

    it("is all that can change on an agent Konveyor manages, and can be emptied", async () => {
      const updates = recordUpdates();
      const java = { name: "java", type: "string" as const, description: "" };
      renderForm({ ...agent, parameters: [java], operatorManaged: true });
      await waitFor(() =>
        expect(modelInput()).toHaveValue("agentic.agent.modelOption")
      );
      const enabled = [
        ...screen.getAllByRole("textbox"),
        ...screen.getAllByRole("checkbox"),
        ...screen.getAllByRole("combobox"),
        addParameter(),
        screen.getByRole("button", { name: "agentic.agent.removeParameter" }),
      ].filter((control) => !control.hasAttribute("disabled"));
      expect(enabled).toEqual([modelInput()]);

      await userEvent.clear(modelInput());
      await userEvent.tab();
      await press(saveButton());
      await waitFor(() => expect(updates).toHaveLength(1));
      expect(updates[0]).toMatchObject({
        model: { id: "" },
        prompt: "Migrate the application.",
      });
    });
  });
});
