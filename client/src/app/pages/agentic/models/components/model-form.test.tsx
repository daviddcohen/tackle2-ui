import userEvent from "@testing-library/user-event";
import { rest } from "msw";
import { MemoryRouter } from "react-router-dom";

import {
  Agent,
  ModelProjection,
  ModelRequest,
  Provider,
  WithId,
} from "@app/agentic";
import { Identity } from "@app/api/models";
import { hub } from "@app/api/rest";
import {
  type AgenticWriteReplies,
  agenticError,
  defaultReply,
  recordAgenticWrites,
  stubAgentic,
  stubAgenticError,
} from "@app/test-config/agentic-stubs";
import { withCapabilities } from "@app/test-config/capabilities";
import {
  fireEvent,
  render,
  screen,
  waitFor,
} from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import { ModelForm } from "./model-form";

const providers: Provider[] = [
  {
    id: "p1",
    name: "Anthropic Production",
    providerType: "anthropic",
    endpoint: "https://api.anthropic.com",
    verificationStatus: "verified",
  },
  {
    id: "p2",
    name: "Azure OpenAI Corp",
    providerType: "azure_openai",
    endpoint: "https://azure.example.com",
    verificationStatus: "verified",
  },
];

const model: ModelProjection = {
  id: "m1",
  name: "Claude 3.7 Sonnet",
  description: "Reasoning model.",
  provider: { id: "p1", name: "Anthropic Production" },
  model: "claude-3-7-sonnet",
  credential: { id: 4, name: "Anthropic key" },
  verificationStatus: "verified",
  isOrganizationDefault: true,
};

const availableModels: Record<string, { id: string; displayName: string }[]> = {
  p1: [{ id: "claude-sonnet-4-6", displayName: "Claude Sonnet 4.6" }],
  p2: [{ id: "gpt-4o", displayName: "GPT-4o" }],
};

const identities: Identity[] = [
  { id: 4, kind: "bearer", name: "Anthropic key" },
  { id: 5, kind: "bearer", name: "Azure key" },
  { id: 6, kind: "source", name: "Git credential" },
];

const agentUsing = (id: string, modelId: string) =>
  ({ id, name: `Agent ${id}`, model: { id: modelId, name: "" } }) as Agent;

const renderForm = (props: React.ComponentProps<typeof ModelForm>) =>
  render(
    <MemoryRouter>
      <ModelForm {...props} />
    </MemoryRouter>
  );

describe("ModelForm", () => {
  let updates: WithId<ModelRequest>[];
  let creates: ModelRequest[];
  let existingModels: ModelProjection[];
  let agents: Agent[];
  let hubIdentities: Identity[];
  let availableModelRequests: string[];

  beforeEach(() => {
    existingModels = [model];
    agents = [];
    hubIdentities = identities;
    availableModelRequests = [];
    stubAgentic(server, {
      agents: () => agents,
      models: () => existingModels,
      providers: async () => {
        await new Promise((resolve) => setTimeout(resolve, 50));
        return providers;
      },
      availableModels: ({ providerId }) => {
        availableModelRequests.push(providerId);
        return availableModels[providerId] ?? [];
      },
    });
    server.use(
      rest.get(hub`/identities`, (_req, res, ctx) =>
        res(ctx.json(hubIdentities))
      )
    );
    expectWrites({});
  });

  /** Records the model writes; only those in `expected` succeed. */
  const expectWrites = (expected: AgenticWriteReplies<"models">) => {
    const writes = recordAgenticWrites(server, "models", expected);
    updates = writes.update;
    creates = writes.create;
  };

  const providerInput = () =>
    screen.getByRole("combobox", { name: "agentic.model.provider" });
  const modelIdInput = () =>
    screen.getByRole("combobox", { name: "agentic.model.modelId" });
  const credentialInput = () =>
    screen.getByRole("combobox", { name: "agentic.model.credential" });
  const nameInput = () => screen.getByRole("textbox", { name: /terms.name/ });

  it("edits without wiping the Model ID; the provider is pre-selected once providers load", async () => {
    expectWrites({ update: defaultReply });
    const user = userEvent.setup();
    const onClose = jest.fn();
    renderForm({ model, onClose });

    // (i18n keys are rendered as-is in tests)
    await waitFor(() =>
      expect(providerInput()).toHaveValue("Anthropic Production")
    );
    // the saved Model ID stays selected even though the provider no longer lists it
    await waitFor(() =>
      expect(modelIdInput()).toHaveValue("claude-3-7-sonnet")
    );

    const description = screen.getByRole("textbox", {
      name: "terms.description",
    });
    await user.clear(description);
    await user.type(description, "Faster reasoning.");
    const save = screen.getByRole("button", { name: "actions.save" });
    await waitFor(() => expect(save).toBeEnabled());
    // a pointer click blurs the field first, and the blur validation briefly disables Save
    fireEvent.click(save);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(updates).toEqual([
      {
        id: "m1",
        name: "Claude 3.7 Sonnet",
        description: "Faster reasoning.",
        provider: { id: "p1" },
        model: "claude-3-7-sonnet",
        endpoint: "https://api.anthropic.com",
        credential: { id: 4 },
      },
    ]);
  });

  it("keeps the name read-only on edit, since a Model cannot be renamed", async () => {
    renderForm({ model, onClose: jest.fn() });
    expect(nameInput()).toBeDisabled();
    expect(nameInput()).toHaveValue("Claude 3.7 Sonnet");
    expect(nameInput()).toHaveAccessibleDescription(
      "agentic.common.nameReadOnly"
    );
  });

  it("rejects a new name that gives an existing Model's resource name", async () => {
    const user = userEvent.setup();
    renderForm({ model: null, onClose: jest.fn() });
    // "Claude 3.7 Sonnet" and this both name the resource claude-3-7-sonnet
    await user.type(nameInput(), "claude-3.7 SONNET");
    await user.tab();
    expect(
      await screen.findByText("agentic.model.validation.nameDuplicate")
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "actions.create" })
    ).toBeDisabled();
  });

  it("says a too long description is too long in the app's own words", async () => {
    const user = userEvent.setup();
    renderForm({ model: null, onClose: jest.fn() });
    const description = screen.getByRole("textbox", {
      name: "terms.description",
    });
    await user.click(description);
    await user.paste("x".repeat(501));
    await user.tab();
    expect(
      await screen.findByText("agentic.model.validation.descriptionMaximum")
    ).toBeInTheDocument();
  });

  it("refuses a name with no Latin letters or digits, such as a Japanese one", async () => {
    const user = userEvent.setup();
    renderForm({ model: null, onClose: jest.fn() });
    await user.type(nameInput(), "日本語");
    await user.tab();
    expect(
      await screen.findByText("agentic.common.nameNoLetters")
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "actions.create" })
    ).toBeDisabled();
  });

  it("clears the Model ID only when the user picks a different provider", async () => {
    const user = userEvent.setup();
    renderForm({ model, onClose: jest.fn() });
    await waitFor(() =>
      expect(modelIdInput()).toHaveValue("claude-3-7-sonnet")
    );
    // the provider options arrive after the form mounts
    await waitFor(() =>
      expect(providerInput()).toHaveValue("Anthropic Production")
    );

    // re-picking the same provider keeps the Model ID
    await user.click(providerInput());
    await user.click((await screen.findAllByRole("option"))[0]);
    expect(modelIdInput()).toHaveValue("claude-3-7-sonnet");

    // another provider clears it
    await user.click(providerInput());
    await user.click((await screen.findAllByRole("option"))[1]);
    await waitFor(() => expect(modelIdInput()).toHaveValue(""));
    expect(
      await screen.findByText("agentic.model.validation.modelRequired")
    ).toBeInTheDocument();
  });

  it.each([
    [{ providers: false, modelCredentials: true }],
    [{ providers: true, modelCredentials: false }],
  ])(
    "keeps the provider read-only on edit when the form cannot set its endpoint and credential (%o)",
    async (switches) => {
      withCapabilities(switches);
      renderForm({ model, onClose: jest.fn() });
      await waitFor(() => expect(providerInput()).toBeDisabled());
      expect(providerInput()).toHaveAccessibleDescription(
        "agentic.model.providerReadOnly"
      );
    }
  );

  it("offers the provider on edit when the form sets its endpoint and credential", async () => {
    renderForm({ model, onClose: jest.fn() });
    await waitFor(() =>
      expect(providerInput()).toHaveValue("Anthropic Production")
    );
    expect(providerInput()).toBeEnabled();
  });

  it("creates the first Model with a credential from the Hub identities", async () => {
    expectWrites({ create: {} as ModelProjection });
    existingModels = [];
    const user = userEvent.setup();
    const onClose = jest.fn();
    renderForm({ model: null, onClose });

    await user.type(nameInput(), "First model");
    await user.click(providerInput());
    await user.click(
      await screen.findByRole("option", { name: /Anthropic Production/ })
    );
    await user.click(modelIdInput());
    await user.click(
      await screen.findByRole("option", { name: "agentic.model.modelIdOption" })
    );

    await user.click(credentialInput());
    // only API-key identities are offered
    const options = await screen.findAllByRole("option");
    expect(options.map((option) => option.textContent?.trim())).toEqual([
      "Anthropic key",
      "Azure key",
    ]);
    await user.click(options[1]);

    const create = screen.getByRole("button", { name: "actions.create" });
    await waitFor(() => expect(create).toBeEnabled());
    fireEvent.click(create);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(creates).toEqual([
      {
        name: "First model",
        description: "",
        provider: { id: "p1" },
        model: "claude-sonnet-4-6",
        endpoint: "https://api.anthropic.com",
        credential: { id: 5 },
      },
    ]);
  });

  /** Fills a new Model with a provider, a Model ID and a credential. */
  const fillCreate = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.type(nameInput(), "First model");
    await user.click(providerInput());
    await user.click(
      await screen.findByRole("option", { name: /Anthropic Production/ })
    );
    await user.click(modelIdInput());
    await user.click(
      await screen.findByRole("option", { name: "agentic.model.modelIdOption" })
    );
    await user.click(credentialInput());
    await user.click((await screen.findAllByRole("option"))[0]);
    const create = screen.getByRole("button", { name: "actions.create" });
    await waitFor(() => expect(create).toBeEnabled());
    return create;
  };

  // The Hub answers a taken resource name with 500 and the Kubernetes message.
  it("shows a name the Hub already has on the Name field and keeps the form open", async () => {
    expectWrites({
      create: agenticError(
        500,
        'gateways.agentic.konveyor.io "first-model" already exists'
      ),
    });
    existingModels = [];
    const user = userEvent.setup();
    const onClose = jest.fn();
    renderForm({ model: null, onClose });
    fireEvent.click(await fillCreate(user));

    expect(
      await screen.findByText("agentic.model.validation.nameDuplicate")
    ).toBeInTheDocument();
    expect(nameInput()).toHaveAttribute("aria-invalid", "true");
    // the taken name stays rejected, so the same create is not sent again
    expect(
      screen.getByRole("button", { name: "actions.create" })
    ).toBeDisabled();
    expect(creates).toHaveLength(1);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("shows a value the Hub rejects on the field it names", async () => {
    expectWrites({
      create: agenticError(
        500,
        'gateways.agentic.konveyor.io "first-model" is invalid: spec.model.name: Invalid value: "claude-sonnet-4-6": not offered by this endpoint'
      ),
    });
    existingModels = [];
    const user = userEvent.setup();
    const onClose = jest.fn();
    renderForm({ model: null, onClose });
    fireEvent.click(await fillCreate(user));

    const message = await screen.findByText("not offered by this endpoint");
    // under the Model ID, in its form group
    expect(modelIdInput().closest(".pf-v6-c-form__group")).toContainElement(
      message
    );
    expect(nameInput()).toHaveAttribute("aria-invalid", "false");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("keeps Model ID disabled until a provider is selected", async () => {
    renderForm({ model: null, onClose: jest.fn() });
    await waitFor(() => expect(modelIdInput()).toBeDisabled());
    expect(screen.getByText("agentic.model.modelHelp")).toBeInTheDocument();
    expect(screen.getByText("agentic.model.providerHelp")).toBeInTheDocument();
  });

  it("names each typeahead input after its field, not the default Type to filter", async () => {
    renderForm({ model: null, onClose: jest.fn() });
    for (const name of [
      "agentic.model.provider",
      "agentic.model.modelId",
      "agentic.model.credential",
    ]) {
      expect(await screen.findByRole("combobox", { name })).toBeInTheDocument();
    }
    expect(
      screen.queryByRole("combobox", { name: "Type to filter" })
    ).toBeNull();
  });

  it("names each picker menu after its field, not its form value", async () => {
    const user = userEvent.setup();
    renderForm({ model, onClose: jest.fn() });
    for (const [input, name, formName] of [
      [providerInput, "agentic.model.provider", "providerId"],
      [credentialInput, "agentic.model.credential", "credentialId"],
    ] as const) {
      await waitFor(() => expect(input()).toBeEnabled());
      await user.click(input());
      await screen.findByRole("listbox");
      // The menu around the options carries the select's label.
      expect(
        screen
          .getAllByLabelText(name)
          .some((element) => element.classList.contains("pf-v6-c-menu"))
      ).toBe(true);
      expect(screen.queryByLabelText(formName)).toBeNull();
      await user.keyboard("{Escape}");
    }
  });

  it("warns that changes apply to the agents using the model", async () => {
    agents = [agentUsing("a1", "m1"), agentUsing("a2", "m1")];
    renderForm({ model, onClose: jest.fn() });
    expect(await screen.findByText("agentic.model.inUse")).toBeInTheDocument();
    expect(screen.queryByText("agentic.model.unreachableTitle")).toBeNull();
  });

  it("counts an Agent that names the model as its second gateway, or is not listed", async () => {
    server.use(
      rest.get("*/hub/agentic/agents", (req, res, ctx) =>
        req.url.searchParams.has("filter")
          ? undefined
          : res(
              ctx.json([
                {
                  metadata: { name: "kubectl-agent" },
                  spec: {
                    image: "agent",
                    gateways: [{ ref: "m2" }, { ref: "m1" }],
                  },
                },
              ])
            )
      )
    );
    renderForm({ model, onClose: jest.fn() });
    expect(await screen.findByText("agentic.model.inUse")).toBeInTheDocument();
  });

  it("never looks unused while the agents load or after they fail", async () => {
    stubAgenticError(server, "agents", 500);
    renderForm({ model, onClose: jest.fn() });
    expect(await screen.findByText("terms.loading")).toBeInTheDocument();
    expect(
      await screen.findByText("agentic.model.editUsageUnchecked", undefined, {
        timeout: 5000,
      })
    ).toBeInTheDocument();
    expect(screen.queryByText("terms.loading")).toBeNull();
  });

  it("shows an unreachable model's status, with the in-use sentence in the same alert", async () => {
    agents = [agentUsing("a1", "m1")];
    renderForm({
      model: {
        ...model,
        verificationStatus: "unreachable",
        statusReason: "No response.",
      },
      onClose: jest.fn(),
    });
    expect(
      await screen.findByText("agentic.model.unreachableTitle")
    ).toBeInTheDocument();
    expect(
      screen.getByText("No response. agentic.model.statusAlertAction")
    ).toBeInTheDocument();
    expect(await screen.findByText("agentic.model.inUse")).toBeInTheDocument();
    // one alert carries both: the modal never stacks two. Its title is an
    // h2 under the modal's h1.
    const titles = screen.getAllByRole("heading", { level: 2 });
    expect(titles).toHaveLength(1);
    expect(titles[0]).toHaveTextContent("agentic.model.unreachableTitle");
  });

  // The form offers the endpoint (through the Provider) or the credential
  // only with these capabilities; with neither, both are the Hub's to fix.
  it.each([
    [{}, "agentic.model.statusAlertAction"],
    [{ providers: false }, "agentic.model.statusAlertAction"],
    [{ modelCredentials: false }, "agentic.model.statusAlertAction"],
    [
      { providers: false, modelCredentials: false },
      "agentic.model.statusAlertActionHub",
    ],
  ])(
    "tells what to do about an unreachable model with capabilities off: %j",
    async (off, action) => {
      withCapabilities(off);
      renderForm({
        model: {
          ...model,
          verificationStatus: "unreachable",
          statusReason: "No response.",
        },
        onClose: jest.fn(),
      });
      expect(
        await screen.findByText("agentic.model.unreachableTitle")
      ).toBeInTheDocument();
      expect(screen.getByText(`No response. ${action}`)).toBeInTheDocument();
    }
  );

  it("says what a pending model means for agents, like the Models table, instead of asking to fix it", async () => {
    renderForm({
      model: {
        ...model,
        verificationStatus: "pending",
        statusReason: "Not run yet.",
      },
      onClose: jest.fn(),
    });
    expect(
      await screen.findByText("agentic.model.pendingTitle")
    ).toBeInTheDocument();
    expect(
      screen.getByText("Not run yet. agentic.model.pendingEffect")
    ).toBeInTheDocument();
    expect(screen.queryByText(/agentic.model.statusAlertAction/)).toBeNull();
  });

  it("links to Credentials when no API-key credential exists", async () => {
    hubIdentities = [{ id: 6, kind: "source", name: "Git credential" }];
    renderForm({ model: null, onClose: jest.fn() });
    expect(
      await screen.findByRole("link", { name: "agentic.model.credentialNone" })
    ).toHaveAttribute("href", "/identities");
  });

  it("keeps the Credentials link once the empty credential field is touched", async () => {
    hubIdentities = [];
    const user = userEvent.setup();
    renderForm({ model: null, onClose: jest.fn() });
    await screen.findByRole("link", { name: "agentic.model.credentialNone" });
    await user.click(credentialInput());
    await user.click(nameInput());
    // the next step stays visible; the required error would replace it
    expect(
      screen.getByRole("link", { name: "agentic.model.credentialNone" })
    ).toBeInTheDocument();
    expect(
      screen.queryByText("agentic.model.validation.credentialRequired")
    ).toBeNull();
    expect(
      screen.getByRole("button", { name: "actions.create" })
    ).toBeDisabled();
  });

  describe("without Provider resources (providers off)", () => {
    beforeEach(() => withCapabilities({ providers: false }));

    const modelIdText = () =>
      screen.getByRole("textbox", { name: /agentic.model.modelId/ });

    // The stubbed Gateway is the edited model, so the write keeps its
    // endpoint: the form sends none without Provider resources.
    const storeAndRender = (stored: ModelProjection, onClose: () => void) => {
      existingModels = [stored];
      renderForm({ model: stored, onClose });
    };

    // The endpoint and credential come from the Gateway and an edit keeps
    // them, so a provider switch would leave them with another provider.
    it("keeps the provider read-only, takes a typed Model ID and keeps the Gateway's endpoint", async () => {
      expectWrites({ update: defaultReply });
      const user = userEvent.setup();
      const onClose = jest.fn();
      storeAndRender(
        {
          ...model,
          provider: { id: "anthropic", name: "anthropic" },
          endpoint: "https://api.anthropic.com",
        },
        onClose
      );
      expect(providerInput()).toHaveValue(
        "agentic.model.providerCatalog.anthropic"
      );
      expect(providerInput()).toBeDisabled();
      expect(providerInput()).toHaveAccessibleDescription(
        "agentic.model.providerReadOnly"
      );
      expect(
        screen.queryByRole("combobox", { name: "agentic.model.modelId" })
      ).toBeNull();
      expect(modelIdText()).toHaveAccessibleDescription(
        "agentic.model.modelIdHelp"
      );
      await user.clear(modelIdText());
      await user.type(modelIdText(), "claude-opus-4-5");

      const save = screen.getByRole("button", { name: "actions.save" });
      await waitFor(() => expect(save).toBeEnabled());
      fireEvent.click(save);

      await waitFor(() => expect(onClose).toHaveBeenCalled());
      expect(updates).toEqual([
        {
          id: "m1",
          name: "Claude 3.7 Sonnet",
          description: "Reasoning model.",
          provider: { id: "anthropic" },
          model: "claude-opus-4-5",
          endpoint: "https://api.anthropic.com",
          credential: { id: 4 },
        },
      ]);
      expect(availableModelRequests).toEqual([]);
    });

    // The controller reads a provider id lowercase with "-" as "_", and its
    // own samples spell these two with hyphens.
    it.each([
      ["aws-bedrock", "aws_bedrock"],
      ["gcp-vertex-ai", "gcp_vertex_ai"],
    ])(
      "names a saved %s as the catalog's %s and saves it as stored",
      async (stored, catalogId) => {
        expectWrites({ update: defaultReply });
        const user = userEvent.setup();
        const onClose = jest.fn();
        storeAndRender(
          {
            ...model,
            provider: { id: stored, name: stored },
            endpoint: "https://models.example.com/v1",
          },
          onClose
        );
        expect(providerInput()).toHaveValue(
          `agentic.model.providerCatalog.${catalogId}`
        );
        await user.clear(modelIdText());
        await user.type(modelIdText(), "new-model");

        const save = screen.getByRole("button", { name: "actions.save" });
        await waitFor(() => expect(save).toBeEnabled());
        fireEvent.click(save);

        await waitFor(() => expect(onClose).toHaveBeenCalled());
        expect(updates).toHaveLength(1);
        expect(updates[0].provider).toEqual({ id: stored });
        expect(updates[0].model).toBe("new-model");
        expect(updates[0].endpoint).toBe("https://models.example.com/v1");
      }
    );

    it("keeps a runtime provider the catalog does not list, and the Gateway's endpoint", async () => {
      expectWrites({ update: defaultReply });
      const user = userEvent.setup();
      const onClose = jest.fn();
      storeAndRender(
        {
          ...model,
          provider: { id: "ollama", name: "ollama" },
          endpoint: "http://ollama.local:11434/v1",
        },
        onClose
      );
      expect(providerInput()).toHaveValue("ollama");
      const modelId = screen.getByRole("textbox", {
        name: /agentic.model.modelId/,
      });
      await user.clear(modelId);
      await user.type(modelId, "llama3.3");
      const save = screen.getByRole("button", { name: "actions.save" });
      await waitFor(() => expect(save).toBeEnabled());
      fireEvent.click(save);

      await waitFor(() => expect(onClose).toHaveBeenCalled());
      expect(updates).toEqual([
        {
          id: "m1",
          name: "Claude 3.7 Sonnet",
          description: "Reasoning model.",
          provider: { id: "ollama" },
          model: "llama3.3",
          endpoint: "http://ollama.local:11434/v1",
          credential: { id: 4 },
        },
      ]);
    });

    it("names a catalog provider by its label", async () => {
      renderForm({
        model: { ...model, provider: { id: "anthropic", name: "anthropic" } },
        onClose: jest.fn(),
      });
      expect(providerInput()).toHaveValue(
        "agentic.model.providerCatalog.anthropic"
      );
    });
  });

  it.each([
    [true, 1],
    [false, 0],
  ])(
    "reads the credentials only with the credentials capability (modelCredentials %s)",
    async (modelCredentials, reads) => {
      withCapabilities({ modelCredentials });
      const credentialReads = jest.fn();
      server.use(
        rest.get(hub`/identities`, (_req, res, ctx) => {
          credentialReads();
          return res(ctx.json(identities));
        })
      );
      renderForm({ model, onClose: jest.fn() });
      await waitFor(() =>
        expect(providerInput()).toHaveValue("Anthropic Production")
      );

      expect(credentialReads).toHaveBeenCalledTimes(reads);
    }
  );

  it("keeps the Model's credential without Hub credentials (modelCredentials off)", async () => {
    withCapabilities({ modelCredentials: false });
    expectWrites({ update: defaultReply });
    const user = userEvent.setup();
    const onClose = jest.fn();
    // the Model reports a credential; the edit sends none, so the Gateway
    // keeps the stored one
    renderForm({ model, onClose });
    await waitFor(() =>
      expect(providerInput()).toHaveValue("Anthropic Production")
    );
    expect(
      screen.queryByRole("combobox", { name: "agentic.model.credential" })
    ).toBeNull();

    await user.click(modelIdInput());
    await user.click(
      await screen.findByRole("option", { name: "agentic.model.modelIdOption" })
    );
    const save = screen.getByRole("button", { name: "actions.save" });
    await waitFor(() => expect(save).toBeEnabled());
    fireEvent.click(save);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(updates).toHaveLength(1);
    expect(updates[0].model).toBe("claude-sonnet-4-6");
    expect(updates[0].credential).toEqual({ id: model.credential?.id });
  });

  it("neither shows nor changes a description without entity descriptions", async () => {
    withCapabilities({ entityDescriptions: false });
    expectWrites({ update: defaultReply });
    const user = userEvent.setup();
    const onClose = jest.fn();
    renderForm({ model, onClose });
    await waitFor(() =>
      expect(providerInput()).toHaveValue("Anthropic Production")
    );
    expect(
      screen.queryByRole("textbox", { name: "terms.description" })
    ).toBeNull();

    await user.click(modelIdInput());
    await user.click(
      await screen.findByRole("option", { name: "agentic.model.modelIdOption" })
    );
    const save = screen.getByRole("button", { name: "actions.save" });
    await waitFor(() => expect(save).toBeEnabled());
    fireEvent.click(save);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(updates).toHaveLength(1);
    // none is sent, so the Gateway keeps the stored description
    expect(updates[0].description).toBe(model.description);
  });
});
