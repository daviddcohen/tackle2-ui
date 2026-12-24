import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw/http";
import { MemoryRouter } from "react-router";

import { Provider } from "@app/agentic";
import { Identity } from "@app/api/models";
import { hub } from "@app/api/rest";
import { NotificationsContext } from "@app/components/NotificationsContext";
import {
  type AgenticWriteReplies,
  agenticError,
  defaultReply,
  recordAgenticWrites,
  stubAgentic,
} from "@app/test-config/agentic-stubs";
import {
  createMockNotifications,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import { ProviderForm } from "./provider-form";

const existing: Provider = {
  id: "1",
  name: "Anthropic Production",
  providerType: "anthropic",
  endpoint: "https://api.anthropic.com",
  credential: { id: 4, name: "Anthropic key" },
  verificationStatus: "verified",
};

const identities: Identity[] = [
  { id: 4, kind: "bearer", name: "Anthropic key" },
  { id: 5, kind: "bearer", name: "Azure key" },
  { id: 6, kind: "source", name: "Git credential" },
  // A proposed kind, which the Hub does not define yet.
  { id: 8, kind: "aws-access-key" as Identity["kind"], name: "AWS key" },
];

const renderForm = (
  provider: Provider | null,
  {
    replies = { create: defaultReply, update: defaultReply },
    credentials = identities,
  }: {
    replies?: AgenticWriteReplies<"providers">;
    credentials?: Identity[];
  } = {}
) => {
  server.use(http.get(hub`/identities`, () => HttpResponse.json(credentials)));
  stubAgentic(server, { models: [], providers: [existing] });
  const writes = recordAgenticWrites(server, "providers", replies);
  const notifications = createMockNotifications();
  const onClose = jest.fn();
  render(
    <NotificationsContext.Provider value={notifications}>
      <MemoryRouter>
        <ProviderForm provider={provider} onClose={onClose} />
      </MemoryRouter>
    </NotificationsContext.Provider>
  );
  return { writes, notifications, onClose };
};

const nameInput = () => screen.getByRole("textbox", { name: /terms.name/ });
const endpointInput = () =>
  screen.getByRole("textbox", { name: /agentic.provider.endpoint/ });
const credentialInput = () =>
  screen.getByRole("combobox", { name: "agentic.provider.credential" });
const typeToggle = () =>
  screen.getByRole("button", { name: "agentic.runWizard.selectValue" });
const createButton = () =>
  screen.getByRole("button", { name: "actions.create" });

const submit = async (button: HTMLElement) => {
  await waitFor(() => expect(button).toBeEnabled());
  // A pointer click would leave the field first, whose check turns Save off.
  button.focus();
  fireEvent.click(button);
};
const pickType = async (type: string) => {
  await userEvent.click(typeToggle());
  await userEvent.click(
    await screen.findByRole("option", {
      name: new RegExp(`^agentic.provider.types.${type}`),
    })
  );
};
/** Opens Credential: the names it offers. */
const offeredCredentials = async () => {
  await userEvent.click(credentialInput());
  return (await screen.findAllByRole("option")).map((option) =>
    option.textContent?.trim()
  );
};
const fillRequired = async () => {
  await userEvent.type(nameInput(), "QA Provider");
  await userEvent.type(endpointInput(), "https://qa.example.com");
  await userEvent.click(credentialInput());
  await userEvent.click(
    await screen.findByRole("option", { name: "Anthropic key" })
  );
};

describe("ProviderForm", () => {
  it("creates a provider with its type and an API key", async () => {
    const { writes, onClose } = renderForm(null);
    await userEvent.type(nameInput(), "  Internal vLLM ");
    await pickType("other");
    // A service in the cluster, by its short name.
    await userEvent.type(endpointInput(), "http://vllm:8000");
    expect(createButton()).toBeDisabled();
    expect(await offeredCredentials()).toEqual(["Anthropic key", "Azure key"]);
    await userEvent.click(screen.getByRole("option", { name: "Azure key" }));
    await submit(createButton());
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(writes.create).toEqual([
      {
        name: "Internal vLLM",
        description: "",
        providerType: "other",
        endpoint: "http://vllm:8000",
        credential: { id: 5 },
      },
    ]);
  });

  it("keeps Create focusable while it saves", async () => {
    const { writes } = renderForm(null, {
      replies: { create: () => new Promise(() => {}) },
    });
    await fillRequired();
    await submit(createButton());
    // The save has begun. The next test would record one still on its way.
    await waitFor(() => expect(writes.create).toHaveLength(1));
    await waitFor(() =>
      expect(createButton()).toHaveAttribute("aria-disabled", "true")
    );
    // A browser takes focus from a disabled button, jsdom does not.
    expect(createButton()).toBeEnabled();
  });

  it("offers a cloud provider its own kind of credential, and needs none", async () => {
    const { writes } = renderForm(null);
    await fillRequired();
    await pickType("aws_bedrock");
    // The API key does not fit this type.
    expect(credentialInput()).toHaveValue("");
    expect(await offeredCredentials()).toEqual(["AWS key"]);
    await userEvent.keyboard("{Escape}");
    await submit(createButton());
    await waitFor(() => expect(writes.create).toHaveLength(1));
    expect(writes.create[0]).toEqual({
      name: "QA Provider",
      description: "",
      providerType: "aws_bedrock",
      endpoint: "https://qa.example.com",
    });
  });

  it("links to Credentials when there is no API key yet", async () => {
    renderForm(null, { credentials: [] });
    expect(
      await screen.findByRole("link", {
        name: "agentic.provider.credentialCreate",
      })
    ).toHaveAttribute("href", "/identities");
  });

  it("refuses a taken name, and an endpoint that is no URL or holds a password", async () => {
    renderForm(null);
    // The same resource name as the provider "Anthropic Production".
    await userEvent.type(nameInput(), "anthropic-production");
    await userEvent.type(endpointInput(), "not a url");
    await userEvent.tab();
    expect(
      await screen.findByText("agentic.provider.validation.nameDuplicate")
    ).toBeInTheDocument();
    expect(
      await screen.findByText("agentic.provider.validation.endpointUrl")
    ).toBeInTheDocument();

    await userEvent.clear(endpointInput());
    await userEvent.type(endpointInput(), "https://qa:S3cret@qa.example.com");
    expect(
      await screen.findByText("agentic.common.urlUserInfo")
    ).toBeInTheDocument();
    expect(createButton()).toBeDisabled();
  });

  it("shows a name the Hub says is taken on Name", async () => {
    const { onClose } = renderForm(null, {
      replies: {
        create: agenticError(
          500,
          'providers.konveyor.io "qa-provider" already exists'
        ),
      },
    });
    await fillRequired();
    await submit(createButton());
    expect(
      await screen.findByText("agentic.provider.validation.nameDuplicate")
    ).toBeInTheDocument();
    expect(nameInput()).toHaveAttribute("aria-invalid", "true");
    expect(nameInput()).toHaveFocus();
    // The same create is not sent again.
    expect(createButton()).toBeDisabled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("shows an endpoint the Hub refuses on Endpoint", async () => {
    const { onClose } = renderForm(null, {
      replies: {
        create: agenticError(
          500,
          'providers.konveyor.io "qa-provider" is invalid: spec.endpoint: Invalid value: "https://qa.example.com": must use https on port 443'
        ),
      },
    });
    await fillRequired();
    await submit(createButton());
    expect(
      await screen.findByText("must use https on port 443")
    ).toBeInTheDocument();
    expect(endpointInput()).toHaveAttribute("aria-invalid", "true");
    expect(onClose).not.toHaveBeenCalled();
    expect(nameInput()).toHaveValue("QA Provider");
  });

  it("says why a save failed, and keeps the form open", async () => {
    const message = "The Hub is out of disk space.";
    const { notifications, onClose } = renderForm(null, {
      replies: { create: agenticError(500, message) },
    });
    await fillRequired();
    await submit(createButton());
    await waitFor(() =>
      expect(notifications.pushNotification).toHaveBeenCalledWith({
        title: "agentic.provider.createFailed",
        message,
        variant: "danger",
      })
    );
    expect(onClose).not.toHaveBeenCalled();
    expect(nameInput()).toHaveValue("QA Provider");
  });

  it("keeps a type of its own, and a credential the Hub no longer lists", async () => {
    const { writes } = renderForm(
      { ...existing, providerType: "google" },
      { credentials: [] }
    );
    await waitFor(() => expect(credentialInput()).toHaveValue("Anthropic key"));
    expect(typeToggle()).toHaveTextContent("google");
    await userEvent.type(
      screen.getByRole("textbox", { name: /terms.description/ }),
      "Edited"
    );
    await submit(screen.getByRole("button", { name: "actions.save" }));
    await waitFor(() => expect(writes.update).toHaveLength(1));
    expect(writes.update[0]).toMatchObject({
      description: "Edited",
      providerType: "google",
      credential: { id: 4 },
    });
  });

  it("says why the provider is unreachable", () => {
    renderForm({
      ...existing,
      verificationStatus: "unreachable",
      statusReason: "No response.",
    });
    expect(
      screen.getByText("No response. agentic.provider.statusAlertAction")
    ).toBeInTheDocument();
  });
});
