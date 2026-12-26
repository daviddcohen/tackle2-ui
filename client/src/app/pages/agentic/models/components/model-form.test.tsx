import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";

import { AvailableModel, ModelProjection, Provider } from "@app/agentic";
import { NotificationsContext } from "@app/components/NotificationsContext";
import {
  type AgenticWriteReplies,
  agenticError,
  defaultReply,
  recordAgenticWrites,
  stubAgentic,
} from "@app/test-config/agentic-stubs";
import { withCapabilities } from "@app/test-config/capabilities";
import {
  createMockNotifications,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import { ModelForm } from "./model-form";

const anthropic: Provider = {
  id: "p1",
  name: "Anthropic Production",
  providerType: "anthropic",
  endpoint: "https://api.anthropic.com",
  verificationStatus: "verified",
};
const azure: Provider = {
  id: "p2",
  name: "Azure OpenAI Corp",
  providerType: "openai",
  endpoint: "https://azure.example.com/openai",
  verificationStatus: "verified",
};
const unlisted: Provider = {
  id: "p3",
  name: "Internal vLLM",
  providerType: "openai",
  endpoint: "http://vllm:8000",
  verificationStatus: "verified",
};

const model: ModelProjection = {
  id: "m1",
  name: "Claude 3.7 Sonnet",
  description: "Reasoning model.",
  provider: { id: "p1", name: "Anthropic Production" },
  model: "claude-3-7-sonnet",
  verificationStatus: "verified",
  isOrganizationDefault: true,
};

const availableModels: Record<string, AvailableModel[]> = {
  p1: [
    {
      id: "claude-sonnet-4-6",
      displayName: "Claude Sonnet 4.6",
      contextWindow: 1000000,
    },
  ],
  p2: [{ id: "gpt-4o", displayName: "gpt-4o" }],
};

/** Opens the form where the Hub has `models`, and records what it sends. */
const renderForm = (
  shown: ModelProjection | null,
  replies: AgenticWriteReplies<"models"> = {
    create: defaultReply,
    update: defaultReply,
  },
  models: ModelProjection[] = shown ? [shown] : []
) => {
  stubAgentic(server, {
    agents: [],
    models,
    providers: [anthropic, azure, unlisted],
    availableModels: ({ providerId }) =>
      availableModels[providerId] ??
      agenticError(503, "The endpoint did not respond."),
  });
  const writes = recordAgenticWrites(server, "models", replies);
  const notifications = createMockNotifications();
  const onClose = jest.fn();
  render(
    <NotificationsContext.Provider value={notifications}>
      <MemoryRouter>
        <ModelForm model={shown} onClose={onClose} />
      </MemoryRouter>
    </NotificationsContext.Provider>
  );
  return { writes, notifications, onClose };
};

const nameInput = () => screen.getByRole("textbox", { name: /terms.name/ });
const providerInput = () =>
  screen.getByRole("combobox", { name: "terms.provider" });
const modelIdInput = () =>
  screen.getByRole("combobox", { name: "agentic.model.modelId" });
/** The Model ID where there is no list to pick it from. */
const modelIdText = () =>
  screen.findByRole("textbox", { name: /agentic.model.modelId/ });
const createButton = () =>
  screen.getByRole("button", { name: "actions.create" });
const saveButton = () => screen.getByRole("button", { name: "actions.save" });

const pickProvider = async (name: RegExp) => {
  await userEvent.click(providerInput());
  await userEvent.click(await screen.findByRole("option", { name }));
};
const retype = async (input: HTMLElement, text: string) => {
  await userEvent.clear(input);
  await userEvent.type(input, text);
};
const submit = async (button: HTMLElement) => {
  await waitFor(() => expect(button).toBeEnabled());
  // A pointer click would leave the field first, whose check turns Save off.
  button.focus();
  fireEvent.click(button);
};
/** Fills a new model of the Anthropic provider and presses Create. */
const createFirstModel = async () => {
  await userEvent.type(nameInput(), "First model");
  await pickProvider(/Anthropic Production/);
  await waitFor(() => expect(modelIdInput()).toBeEnabled());
  await userEvent.click(modelIdInput());
  await userEvent.click(
    await screen.findByRole("option", { name: "agentic.model.modelIdOption" })
  );
  await submit(createButton());
};

describe("ModelForm", () => {
  it("creates a model with the context window its provider reports", async () => {
    const { writes, onClose } = renderForm(null);
    await createFirstModel();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(writes.create).toEqual([
      {
        name: "First model",
        description: "",
        provider: {
          id: "p1",
          providerType: "anthropic",
          endpoint: "https://api.anthropic.com",
        },
        model: "claude-sonnet-4-6",
        contextWindow: 1000000,
      },
    ]);
  });

  it("renames a model, but not to a name another one has, and keeps the rest", async () => {
    // Its window was set by hand: the one its provider lists is another.
    const stored = {
      ...model,
      model: "claude-sonnet-4-6",
      contextWindow: 500000,
    };
    const { writes, onClose } = renderForm(stored, undefined, [
      stored,
      { ...model, id: "m2", name: "GPT 4o" },
    ]);
    await waitFor(() =>
      expect(providerInput()).toHaveValue("Anthropic Production")
    );
    // Both names give the resource gpt-4o.
    await retype(nameInput(), "gpt-4o");
    expect(
      await screen.findByText("agentic.model.validation.nameDuplicate")
    ).toBeInTheDocument();
    expect(saveButton()).toBeDisabled();

    await retype(nameInput(), " Claude Sonnet ");
    await submit(saveButton());
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(writes.update).toEqual([
      expect.objectContaining({
        id: "m1",
        name: "Claude Sonnet",
        description: "Reasoning model.",
        model: "claude-sonnet-4-6",
        contextWindow: 500000,
      }),
    ]);
  });

  it("clears the model ID when another provider is picked", async () => {
    renderForm(model);
    await waitFor(() =>
      expect(providerInput()).toHaveValue("Anthropic Production")
    );
    await pickProvider(/Anthropic Production/);
    expect(modelIdInput()).toHaveValue("claude-3-7-sonnet");
    await pickProvider(/Azure OpenAI Corp/);
    await waitFor(() => expect(modelIdInput()).toHaveValue(""));
    await waitFor(() => expect(saveButton()).toBeDisabled());
  });

  it("takes a typed model ID when the provider cannot list its models", async () => {
    const { writes } = renderForm(null);
    await userEvent.type(nameInput(), "Mistral");
    await pickProvider(/Internal vLLM/);
    const typed = await modelIdText();
    expect(typed).toHaveAccessibleDescription("agentic.model.modelListFailed");
    await userEvent.type(typed, "mistral-large");
    await submit(createButton());
    await waitFor(() => expect(writes.create).toHaveLength(1));
    expect(writes.create[0]).toMatchObject({
      model: "mistral-large",
      contextWindow: 200000,
    });
  });

  // An Azure deployment name is not in the provider's list.
  it("keeps a typed model ID the list does not have, but refuses spaces in it", async () => {
    const { writes } = renderForm(null);
    await userEvent.type(nameInput(), "Corp GPT");
    await pickProvider(/Azure OpenAI Corp/);
    await waitFor(() => expect(modelIdInput()).toBeEnabled());
    await userEvent.type(modelIdInput(), "Corp GPT 4o{Enter}");
    expect(
      await screen.findByText("agentic.model.validation.modelNoSpaces")
    ).toBeInTheDocument();
    expect(createButton()).toBeDisabled();

    await retype(modelIdInput(), "corp-gpt4o");
    // A click elsewhere, with no option picked.
    await userEvent.click(nameInput());
    expect(modelIdInput()).toHaveValue("corp-gpt4o");
    await submit(createButton());
    await waitFor(() => expect(writes.create).toHaveLength(1));
    expect(writes.create[0]).toMatchObject({ model: "corp-gpt4o" });
  });

  it("without `providers` and `entityDescriptions`, changes only the model ID and keeps the endpoint", async () => {
    withCapabilities({ providers: false, entityDescriptions: false });
    const { writes } = renderForm({
      ...model,
      provider: { id: "aws-bedrock", name: "aws-bedrock" },
      isRuntimeProvider: true,
      endpoint: "https://models.example.com",
      contextWindow: 128000,
    });
    expect(nameInput()).toBeDisabled();
    expect(nameInput()).toHaveAccessibleDescription(
      "agentic.common.nameReadOnly"
    );
    const provider = screen.getByRole("textbox", {
      name: "terms.provider",
    });
    expect(provider).toHaveAttribute("readonly");
    expect(provider).toHaveAccessibleDescription(
      "agentic.model.providerReadOnly agentic.model.providerEndpoint"
    );
    expect(
      screen.queryByRole("textbox", { name: "terms.description" })
    ).toBeNull();
    await retype(await modelIdText(), "new-model");
    await submit(saveButton());
    await waitFor(() => expect(writes.update).toHaveLength(1));
    // Without a provider in the request, `updateModel` keeps the stored
    // endpoint and credential.
    expect(writes.update[0]).toEqual({
      id: "m1",
      name: "Claude 3.7 Sonnet",
      description: "Reasoning model.",
      model: "new-model",
      contextWindow: 128000,
    });
  });

  it("shows a name the Hub says is taken on Name", async () => {
    const { onClose } = renderForm(null, {
      create: agenticError(
        500,
        'gateways.konveyor.io "first-model" already exists'
      ),
    });
    await createFirstModel();
    expect(
      await screen.findByText("agentic.model.validation.nameDuplicate")
    ).toBeInTheDocument();
    expect(nameInput()).toHaveAttribute("aria-invalid", "true");
    expect(nameInput()).toHaveFocus();
    // The same create is not sent again.
    expect(createButton()).toBeDisabled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("shows a model ID the Hub refuses on Model ID", async () => {
    const { onClose } = renderForm(null, {
      create: agenticError(
        500,
        'gateways.konveyor.io "first-model" is invalid: spec.model.name: Invalid value: "claude-sonnet-4-6": not offered by this endpoint'
      ),
    });
    await createFirstModel();
    const message = await screen.findByText("not offered by this endpoint");
    expect(modelIdInput().closest(".pf-v6-c-form__group")).toContainElement(
      message
    );
    expect(onClose).not.toHaveBeenCalled();
  });

  it("says why a save failed, and keeps the form open", async () => {
    const message = "The Hub is out of disk space.";
    const { notifications, onClose } = renderForm(null, {
      create: agenticError(500, message),
    });
    await createFirstModel();
    await waitFor(() =>
      expect(notifications.pushNotification).toHaveBeenCalledWith({
        title: "agentic.model.createFailed",
        message,
        variant: "danger",
      })
    );
    expect(onClose).not.toHaveBeenCalled();
    expect(nameInput()).toHaveValue("First model");
  });

  it("says why the model is unreachable", async () => {
    renderForm({
      ...model,
      verificationStatus: "unreachable",
      statusReason: "No response.",
    });
    expect(
      await screen.findByText("No response. agentic.model.unreachableEffect")
    ).toBeInTheDocument();
  });
});
