import userEvent from "@testing-library/user-event";
import { TFunction } from "i18next";
import { MemoryRouter } from "react-router-dom";

import { Agent, ModelProjection, Skill, SkillCollection } from "@app/agentic";
import { NotificationsContext } from "@app/components/NotificationsContext";
import {
  agenticError,
  defaultReply,
  recordAgenticWrites,
  stubAgentic,
  stubAgenticError,
} from "@app/test-config/agentic-stubs";
import { withCapabilities } from "@app/test-config/capabilities";
import {
  createMockNotifications,
  render,
  screen,
  waitFor,
  within,
} from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import { AgentForm } from "./agent-form";
import {
  findDuplicateParameterIndex,
  findUndeclaredPromptReferences,
  isValidParameterDefault,
  parametersSchema,
} from "./agent-parameters-field";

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

/** The text inputs of one parameter column, in row order. */
const parameterInputs = (label: string) =>
  screen.queryAllByRole("textbox", { name: label });
const parameterName = (index: number) =>
  parameterInputs("agentic.agent.parameterName")[index];
const parameterDefault = (index: number) =>
  parameterInputs("agentic.agent.parameterDefault")[index];
const saveButton = () => screen.getByRole("button", { name: "actions.save" });
const createButton = () =>
  screen.getByRole("button", { name: "actions.create" });

/**
 * The Skills control: the smallest element that holds both its input and
 * its toggle button, so the chips, the count and the clear button in it are
 * part of the one multi-select.
 */
const skillsControl = () => {
  const input = screen.getByRole("combobox", { name: "agentic.agent.skills" });
  const toggle = screen.getByRole("button", {
    name: "agentic.agent.skillsSelect",
  });
  let control = input.parentElement;
  while (control != null && !control.contains(toggle)) {
    control = control.parentElement;
  }
  expect(control).not.toBeNull();
  return control as HTMLElement;
};

describe("AgentForm", () => {
  beforeEach(() => {
    stubAgentic(server, {
      agents: [agent],
      models,
      skills,
      skillCollections,
    });
  });

  it("names the Model typeahead input after its field", async () => {
    render(<AgentForm agent={agent} onClose={jest.fn()} />);
    expect(
      await screen.findByRole("combobox", { name: "agentic.agent.model" })
    ).toBeInTheDocument();
  });

  it("keeps selected Skills inside one searchable multi-select", async () => {
    const user = userEvent.setup();
    render(<AgentForm agent={agent} onClose={jest.fn()} />);

    const combobox = await screen.findByRole("combobox", {
      name: "agentic.agent.skills",
    });
    const control = skillsControl();

    await waitFor(() =>
      expect(within(control).getByLabelText("First Skill")).toBeVisible()
    );
    expect(
      within(control).getByLabelText("composed.selectedCount")
    ).toHaveTextContent("1");

    await user.click(combobox);
    await user.click(await screen.findByText("Second Skill"));

    expect(within(control).getByLabelText("Second Skill")).toBeVisible();
    expect(
      within(control).getByLabelText("composed.selectedCount")
    ).toHaveTextContent("2");

    await user.click(
      within(control).getAllByLabelText("terms.removeSelection")[0]
    );
    expect(
      within(control).queryByLabelText("First Skill")
    ).not.toBeInTheDocument();

    await user.click(within(control).getByLabelText("actions.clearInputValue"));
    expect(
      within(control).queryByLabelText("Second Skill")
    ).not.toBeInTheDocument();

    await user.type(combobox, "Second{ArrowDown}{Enter}");
    expect(within(control).getByLabelText("Second Skill")).toBeVisible();
  });

  it("says the agent uses its skills in every stage it runs", async () => {
    render(<AgentForm agent={agent} onClose={jest.fn()} />);

    await screen.findByLabelText("agentic.agent.skillsSelect");
    expect(
      screen.getByPlaceholderText("agentic.agent.selectSkills")
    ).toHaveAccessibleDescription("agentic.agent.skillsHelp");
  });

  it("opens the parameters group when the agent has parameters or one is added", async () => {
    const user = userEvent.setup();
    const { unmount } = render(
      <AgentForm
        agent={{
          ...agent,
          parameters: [
            { name: "instructions", type: "string", description: "" },
          ],
        }}
        onClose={jest.fn()}
      />
    );
    await screen.findByLabelText("agentic.agent.skillsSelect");
    expect(
      screen.getByRole("button", { name: /agentic\.agent\.parameters/ })
    ).toHaveAttribute("aria-expanded", "true");
    expect(parameterName(0)).toHaveValue("instructions");
    unmount();

    render(<AgentForm agent={agent} onClose={jest.fn()} />);
    await screen.findByLabelText("agentic.agent.skillsSelect");
    const toggle = screen.getByRole("button", {
      name: /agentic\.agent\.parameters/,
    });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    await user.click(
      screen.getByRole("button", { name: "agentic.agent.addParameter" })
    );
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(parameterName(0)).toBeVisible();
    await user.click(
      screen.getByRole("button", { name: "agentic.agent.removeParameter" })
    );
    expect(parameterInputs("agentic.agent.parameterName")).toHaveLength(0);
  });

  it("rejects duplicate parameter names and defaults that do not match the type", async () => {
    const user = userEvent.setup();
    render(<AgentForm agent={agent} onClose={jest.fn()} />);
    await screen.findByLabelText("agentic.agent.skillsSelect");

    const addParameter = screen.getByRole("button", {
      name: "agentic.agent.addParameter",
    });
    await user.click(addParameter);
    await user.type(parameterName(0), "p1");
    await user.click(addParameter);
    await user.type(parameterName(1), "P1");

    expect(
      await screen.findByText("agentic.agent.validation.parameterNameDuplicate")
    ).toBeInTheDocument();
    expect(saveButton()).toBeDisabled();

    await user.clear(parameterName(1));
    await user.type(parameterName(1), "p2");
    await user.selectOptions(
      screen.getAllByRole("combobox", {
        name: "agentic.agent.parameterType",
      })[1],
      "number"
    );
    await user.type(parameterDefault(1), "not-a-number");
    await waitFor(() =>
      expect(
        screen.queryByText("agentic.agent.validation.parameterNameDuplicate")
      ).toBeNull()
    );
    expect(
      await screen.findByText("agentic.agent.validation.parameterDefaultType")
    ).toBeInTheDocument();
    expect(saveButton()).toBeDisabled();

    await user.clear(parameterDefault(1));
    await user.type(parameterDefault(1), "42");
    await waitFor(() => expect(saveButton()).toBeEnabled());
  });

  it("refuses a parameter name the controller does not accept, on its row", async () => {
    const user = userEvent.setup();
    render(<AgentForm agent={agent} onClose={jest.fn()} />);
    await screen.findByLabelText("agentic.agent.skillsSelect");
    await user.click(
      screen.getByRole("button", { name: "agentic.agent.addParameter" })
    );
    await user.type(parameterName(0), "target-version");
    expect(
      await screen.findByText("agentic.agent.validation.parameterNamePattern")
    ).toBeInTheDocument();
    expect(saveButton()).toBeDisabled();

    await user.clear(parameterName(0));
    await user.type(parameterName(0), "target_version");
    await waitFor(() => expect(saveButton()).toBeEnabled());
  });

  it("flags a prompt reference to an undeclared parameter, also after a rename", async () => {
    const user = userEvent.setup();
    render(<AgentForm agent={agent} onClose={jest.fn()} />);
    await screen.findByLabelText("agentic.agent.skillsSelect");
    const prompt = screen.getByRole("textbox", {
      name: "agentic.agent.personaPrompt",
    });
    await user.clear(prompt);
    await user.type(prompt, "Migrate to $(agent.target)");
    expect(
      await screen.findByText(
        "agentic.agent.validation.promptUndeclaredParameter"
      )
    ).toBeInTheDocument();
    expect(saveButton()).toBeDisabled();

    // Declaring it clears the error, without touching the prompt again.
    await user.click(
      screen.getByRole("button", { name: "agentic.agent.addParameter" })
    );
    await user.type(parameterName(0), "target");
    await waitFor(() =>
      expect(
        screen.queryByText("agentic.agent.validation.promptUndeclaredParameter")
      ).toBeNull()
    );
    await waitFor(() => expect(saveButton()).toBeEnabled());

    // Renaming the parameter the prompt still uses flags the prompt again.
    await user.type(parameterName(0), "_version");
    expect(
      await screen.findByText(
        "agentic.agent.validation.promptUndeclaredParameter"
      )
    ).toBeInTheDocument();
    expect(saveButton()).toBeDisabled();
  });

  it("says why Save is off after renaming a parameter that the saved prompt uses", async () => {
    const user = userEvent.setup();
    render(
      <AgentForm
        agent={{
          ...agent,
          prompt: "Migrate to $(agent.target).",
          parameters: [{ name: "target", type: "string", description: "" }],
        }}
        onClose={jest.fn()}
      />
    );
    await screen.findByLabelText("agentic.agent.skillsSelect");
    expect(
      screen.queryByText("agentic.agent.validation.promptUndeclaredParameter")
    ).toBeNull();

    await user.type(parameterName(0), "_version");
    expect(
      await screen.findByText(
        "agentic.agent.validation.promptUndeclaredParameter"
      )
    ).toBeInTheDocument();
    expect(saveButton()).toBeDisabled();
  });

  it("shows a saved prompt's undeclared reference on open, so Save is never off without a reason", async () => {
    const user = userEvent.setup();
    render(
      <AgentForm
        agent={{ ...agent, prompt: "Migrate to $(agent.target)." }}
        onClose={jest.fn()}
      />
    );
    expect(
      await screen.findByText(
        "agentic.agent.validation.promptUndeclaredParameter"
      )
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: "agentic.agent.addParameter" })
    );
    await user.type(parameterName(0), "other");
    expect(
      screen.getByText("agentic.agent.validation.promptUndeclaredParameter")
    ).toBeInTheDocument();
    expect(saveButton()).toBeDisabled();
  });

  it("keeps the name of an existing agent read-only and says why", async () => {
    const { unmount } = render(<AgentForm agent={agent} onClose={jest.fn()} />);
    const name = await screen.findByRole("textbox", { name: "terms.name" });
    expect(name).toHaveValue("Migration Agent");
    expect(name).toBeDisabled();
    expect(name).toHaveAccessibleDescription("agentic.common.nameReadOnly");
    unmount();

    render(<AgentForm agent={null} onClose={jest.fn()} />);
    const newName = await screen.findByRole("textbox", { name: "terms.name" });
    expect(newName).toBeEnabled();
    expect(screen.queryByText("agentic.common.nameReadOnly")).toBeNull();
  });

  it("refuses a name with no Latin letters or digits, such as a Japanese one", async () => {
    const user = userEvent.setup();
    render(<AgentForm agent={null} onClose={jest.fn()} />);
    const name = await screen.findByRole("textbox", { name: "terms.name" });
    await user.type(name, "移行エージェント");
    await user.tab();
    expect(
      await screen.findByText("agentic.common.nameNoLetters")
    ).toBeInTheDocument();
    expect(createButton()).toBeDisabled();
  });

  it("shows a name the Hub says is taken on Name, also when it is typed again", async () => {
    const user = userEvent.setup();
    const writes = recordAgenticWrites(server, "agents", {
      create: agenticError(
        500,
        'agents.konveyor.io "taken-agent" already exists'
      ),
    });
    render(<AgentForm agent={null} onClose={jest.fn()} />);
    const name = await screen.findByRole("textbox", { name: "terms.name" });
    await user.type(name, "Taken agent");
    // Leave the last field before Create: leaving a field validates it,
    // which briefly disables Create.
    await user.click(
      screen.getByRole("textbox", { name: "agentic.agent.capabilities" })
    );
    await user.tab();
    await waitFor(() => expect(createButton()).toBeEnabled());
    await user.click(createButton());
    await waitFor(() => expect(writes.create).toHaveLength(1));

    const taken = "agentic.agent.validation.nameDuplicate";
    expect(await screen.findByText(taken)).toBeInTheDocument();
    expect(name).toHaveFocus();

    await user.clear(name);
    await user.type(name, "Another agent");
    await waitFor(() => expect(screen.queryByText(taken)).toBeNull());
    await user.clear(name);
    await user.type(name, "Taken agent");
    expect(await screen.findByText(taken)).toBeInTheDocument();
    expect(createButton()).toBeDisabled();
  });

  it("shows the Hub's refusal of the parameters on the Parameters group, open", async () => {
    const user = userEvent.setup();
    const writes = recordAgenticWrites(server, "agents", {
      update: agenticError(
        500,
        'agents.agentic.konveyor.io "migration-agent" is invalid: spec.params: Too many: 2: must have at most 1 items'
      ),
    });
    const notifications = createMockNotifications();
    const onClose = jest.fn();
    render(
      <NotificationsContext.Provider value={notifications}>
        <AgentForm
          agent={{
            ...agent,
            parameters: [
              { name: "target", type: "string", description: "" },
              { name: "source", type: "string", description: "" },
            ],
          }}
          onClose={onClose}
        />
      </NotificationsContext.Provider>
    );
    await screen.findByLabelText("agentic.agent.skillsSelect");
    // Closed before the save: the refusal opens it.
    const toggle = screen.getByRole("button", {
      name: /agentic\.agent\.parameters/,
    });
    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    await user.type(
      screen.getByRole("textbox", { name: "agentic.agent.capabilities" }),
      "Java"
    );
    await user.tab();
    await waitFor(() => expect(saveButton()).toBeEnabled());
    await user.click(saveButton());
    await waitFor(() => expect(writes.update).toHaveLength(1));

    const refusal = "must have at most 1 items";
    expect(await screen.findByText(refusal)).toBeInTheDocument();
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(onClose).not.toHaveBeenCalled();
    expect(notifications.pushNotification).not.toHaveBeenCalled();

    // Changing the parameters clears it, as editing a refused field does.
    await user.click(
      screen.getAllByRole("button", {
        name: "agentic.agent.removeParameter",
      })[1]
    );
    await waitFor(() => expect(screen.queryByText(refusal)).toBeNull());
    await waitFor(() => expect(saveButton()).toBeEnabled());
  });

  it("clears the Hub's refusal of the parameters when a row is edited", async () => {
    const user = userEvent.setup();
    recordAgenticWrites(server, "agents", {
      update: agenticError(
        500,
        'agents.agentic.konveyor.io "migration-agent" is invalid: spec.params[0].name: Invalid value: "target": spec.params[0].name in body is reserved'
      ),
    });
    render(
      <AgentForm
        agent={{
          ...agent,
          parameters: [{ name: "target", type: "string", description: "" }],
        }}
        onClose={jest.fn()}
      />
    );
    await screen.findByLabelText("agentic.agent.skillsSelect");
    await user.type(
      screen.getByRole("textbox", { name: "agentic.agent.capabilities" }),
      "Java"
    );
    await user.tab();
    await waitFor(() => expect(saveButton()).toBeEnabled());
    await user.click(saveButton());

    const refusal = "spec.params[0].name in body is reserved";
    expect(await screen.findByText(refusal)).toBeInTheDocument();
    await user.type(parameterName(0), "_version");
    await waitFor(() => expect(screen.queryByText(refusal)).toBeNull());
    await waitFor(() => expect(saveButton()).toBeEnabled());
  });

  it("saves an agent whose name the create rules would refuse", async () => {
    // A two-character Kubernetes name, created outside the UI.
    const user = userEvent.setup();
    const writes = recordAgenticWrites(server, "agents", {
      update: defaultReply,
    });
    render(<AgentForm agent={{ ...agent, name: "ab" }} onClose={jest.fn()} />);
    const capabilities = await screen.findByRole("textbox", {
      name: "agentic.agent.capabilities",
    });
    await user.type(capabilities, "Java");
    // Blur first: validation on blur briefly disables Save.
    await user.tab();
    await waitFor(() => expect(saveButton()).toBeEnabled());
    await user.click(saveButton());
    await waitFor(() => expect(writes.update).toHaveLength(1));
    expect(writes.update[0]).toMatchObject({ name: "ab" });
  });

  it("sends the description and capabilities it shows", async () => {
    const user = userEvent.setup();
    const writes = recordAgenticWrites(server, "agents", {
      update: defaultReply,
    });
    render(
      <AgentForm
        agent={{ ...agent, capabilities: ["Java"] }}
        onClose={jest.fn()}
      />
    );
    const capabilities = await screen.findByRole("textbox", {
      name: "agentic.agent.capabilities",
    });
    await user.type(capabilities, "{Enter}Quarkus");
    // Blur first: validation on blur briefly disables Save.
    await user.tab();
    await waitFor(() => expect(saveButton()).toBeEnabled());
    await user.click(saveButton());
    await waitFor(() => expect(writes.update).toHaveLength(1));
    expect(writes.update[0]).toMatchObject({
      name: "Migration Agent",
      description: "Migrates applications.",
      capabilities: ["Java", "Quarkus"],
    });
  });

  it("has no description or capabilities where the server stores none, and sends neither", async () => {
    withCapabilities({ entityDescriptions: false, agentCapabilities: false });
    // An update keeps the rest of the stored spec, so the stored agent has
    // neither field. The form's agent still has both: neither reaches the Hub.
    stubAgentic(server, {
      agents: [{ ...agent, description: "", capabilities: [] }],
    });
    const user = userEvent.setup();
    const writes = recordAgenticWrites(server, "agents", {
      update: defaultReply,
    });
    render(
      <AgentForm
        agent={{ ...agent, capabilities: ["Java"] }}
        onClose={jest.fn()}
      />
    );
    const prompt = await screen.findByRole("textbox", {
      name: "agentic.agent.personaPrompt",
    });
    expect(
      screen.queryByRole("textbox", { name: "terms.description" })
    ).toBeNull();
    expect(
      screen.queryByRole("textbox", { name: "agentic.agent.capabilities" })
    ).toBeNull();

    await user.type(prompt, " Keep the tests green.");
    // Blur first: validation on blur briefly disables Save.
    await user.tab();
    await waitFor(() => expect(saveButton()).toBeEnabled());
    await user.click(saveButton());
    await waitFor(() => expect(writes.update).toHaveLength(1));
    expect(writes.update[0]).toMatchObject({
      description: "",
      capabilities: [],
      prompt: "Migrate the application. Keep the tests green.",
    });
  });
});

describe("AgentForm model", () => {
  const model = (
    id: string,
    verificationStatus: ModelProjection["verificationStatus"],
    isOrganizationDefault = false
  ): ModelProjection => ({
    id,
    name: `Model ${id}`,
    provider: { id: "1", name: "Provider" },
    model: `model-${id}`,
    verificationStatus,
    isOrganizationDefault,
  });
  const useModels = (list: ModelProjection[]) =>
    stubAgentic(server, {
      agents: [agent],
      models: list,
      skills: [],
      skillCollections: [],
    });
  const renderInRouter = (ui: React.ReactElement) =>
    render(<MemoryRouter>{ui}</MemoryRouter>);
  const modelInput = () =>
    screen.getByRole("combobox", { name: "agentic.agent.model" });

  it("preselects the verified organization default and marks it Default", async () => {
    const user = userEvent.setup();
    useModels([model("1", "verified"), model("2", "verified", true)]);
    renderInRouter(<AgentForm agent={null} onClose={jest.fn()} />);
    await waitFor(() =>
      expect(modelInput()).toHaveValue("agentic.agent.modelOption")
    );
    expect(screen.getByText("agentic.agent.modelHelp")).toBeInTheDocument();
    await user.click(modelInput());
    const options = await screen.findAllByRole("option");
    expect(options).toHaveLength(2);
    expect(options[1]).toHaveTextContent("agentic.agent.modelDefault");
    expect(options[0]).not.toHaveTextContent("agentic.agent.modelDefault");
  });

  it("preselects nothing and marks no Default without an organization default", async () => {
    withCapabilities({ defaultModel: false });
    const user = userEvent.setup();
    useModels([model("1", "verified"), model("2", "verified", true)]);
    renderInRouter(<AgentForm agent={null} onClose={jest.fn()} />);
    await waitFor(() => expect(modelInput()).toBeEnabled());
    expect(modelInput()).toHaveValue("");
    await user.click(modelInput());
    const options = await screen.findAllByRole("option");
    expect(options).toHaveLength(2);
    options.forEach((option) =>
      expect(option).not.toHaveTextContent("agentic.agent.modelDefault")
    );
  });

  it("does not preselect a default that is not verified", async () => {
    useModels([model("1", "verified"), model("2", "pending", true)]);
    renderInRouter(<AgentForm agent={null} onClose={jest.fn()} />);
    await screen.findByText("agentic.agent.modelHelp");
    await waitFor(() => expect(modelInput()).toBeEnabled());
    expect(modelInput()).toHaveValue("");
  });

  it("disables the field and says why when no model is verified", async () => {
    useModels([model("1", "pending", true), model("2", "unreachable")]);
    renderInRouter(<AgentForm agent={null} onClose={jest.fn()} />);
    expect(
      await screen.findByText("agentic.agent.noVerifiedModels")
    ).toBeInTheDocument();
    expect(modelInput()).toBeDisabled();
    expect(screen.queryByText("agentic.agent.modelHelp")).toBeNull();
  });

  it("says the models could not be loaded instead of none verified", async () => {
    useModels([]);
    stubAgenticError(server, "models", 500);
    renderInRouter(<AgentForm agent={null} onClose={jest.fn()} />);
    expect(
      await screen.findByText("agentic.agent.modelsUnavailable", undefined, {
        timeout: 5000,
      })
    ).toBeInTheDocument();
    expect(modelInput()).toBeDisabled();
    expect(screen.queryByText("agentic.agent.noVerifiedModels")).toBeNull();
    expect(screen.queryByText("agentic.agent.modelHelp")).toBeNull();
  });

  it("offers a model whose provider the Hub does not probe, without a warning", async () => {
    // Ready with reason VerificationSkipped (Bedrock, Vertex AI): usable.
    const user = userEvent.setup();
    useModels([model("1", "notVerified"), model("2", "pending")]);
    renderInRouter(<AgentForm agent={agent} onClose={jest.fn()} />);
    await screen.findByText("agentic.agent.modelHelp");
    expect(modelInput()).toHaveValue("agentic.agent.modelOption");
    expect(screen.queryByText("agentic.agent.modelNotVerifiedHelp")).toBeNull();
    await user.click(modelInput());
    expect(await screen.findAllByRole("option")).toHaveLength(1);
  });

  it("warns when the agent's current model is not verified", async () => {
    useModels([model("1", "unreachable"), model("2", "verified", true)]);
    renderInRouter(<AgentForm agent={agent} onClose={jest.fn()} />);
    expect(
      await screen.findByText("agentic.agent.modelNotVerifiedHelp")
    ).toBeInTheDocument();
    expect(modelInput()).toHaveValue("agentic.agent.modelOption");
    expect(screen.queryByText("agentic.agent.modelHelp")).toBeNull();
  });
});

describe("agent parameter rules", () => {
  it("validates typed defaults", () => {
    expect(isValidParameterDefault("number", "")).toBe(true);
    expect(isValidParameterDefault("number", " 3.5 ")).toBe(true);
    expect(isValidParameterDefault("number", "abc")).toBe(false);
    expect(isValidParameterDefault("boolean", "true")).toBe(true);
    expect(isValidParameterDefault("boolean", "yes")).toBe(false);
    expect(isValidParameterDefault("string", "anything")).toBe(true);
  });

  it("accepts only parameter names the controller accepts", () => {
    const valid = (name: string) =>
      parametersSchema(
        ((key: string) => key) as unknown as TFunction
      ).isValidSync([
        { name, type: "string", description: "", defaultValue: "" },
      ]);
    expect(valid("target_version")).toBe(true);
    expect(valid("_x1")).toBe(true);
    expect(valid(" Target ")).toBe(true);
    expect(valid("target-version")).toBe(false);
    expect(valid("target version")).toBe(false);
    expect(valid("1st")).toBe(false);
  });

  it("finds prompt references to undeclared parameters, by exact name", () => {
    expect(
      findUndeclaredPromptReferences(
        "Go to $(agent.target), $(agent.target) and $(agent.Ok) with $(agent.ok) on $(workflow.branch).",
        ["ok"]
      )
    ).toEqual(["target", "Ok"]);
    expect(findUndeclaredPromptReferences("No references.", [])).toEqual([]);
    // Not the controller's reference syntax: left alone, as it leaves it.
    expect(
      findUndeclaredPromptReferences("$(agent.target-version) $agent.x", [])
    ).toEqual([]);
  });

  it("finds the first repeated parameter name, ignoring case and blanks", () => {
    expect(findDuplicateParameterIndex([{ name: "a" }, { name: "b" }])).toBe(
      -1
    );
    expect(findDuplicateParameterIndex([{ name: "" }, { name: " " }])).toBe(-1);
    expect(
      findDuplicateParameterIndex([
        { name: "a" },
        { name: "b" },
        { name: " A" },
      ])
    ).toBe(2);
  });
});
