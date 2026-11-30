import userEvent from "@testing-library/user-event";

import { ModelProjection, Provider, ProviderRequest } from "@app/agentic";
import {
  agenticError,
  recordAgenticWrites,
  stubAgentic,
  stubAgenticError,
} from "@app/test-config/agentic-stubs";
import {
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
  endpoint: "https://api.anthropic.com/v1",
  verificationStatus: "verified",
};

const nameInput = () => screen.getByRole("textbox", { name: /terms.name/ });
const endpointInput = () =>
  screen.getByRole("textbox", { name: /agentic.provider.endpoint/ });
const submit = () => screen.getByRole("button", { name: "actions.create" });

const modelUsing = (id: string, providerId: string) =>
  ({ id, name: id, provider: { id: providerId, name: "" } }) as ModelProjection;

describe("ProviderForm", () => {
  let created: ProviderRequest[];
  let rejected: number;
  let createStatus: number;
  let models: ModelProjection[];

  beforeEach(() => {
    created = [];
    rejected = 0;
    createStatus = 201;
    models = [];
    stubAgentic(server, {
      models: () => models,
      providers: [existing],
    });
    recordAgenticWrites(server, "providers", {});
  });

  /** Accepts provider creates, answering per `createStatus`. */
  const expectCreates = () =>
    recordAgenticWrites(server, "providers", {
      create: (request) => {
        if (createStatus !== 201) {
          rejected += 1;
          return agenticError(createStatus, "Provider name already exists.");
        }
        created.push(request);
        // The created provider: the request with its id and status.
        return {
          ...request,
          id: "9",
          verificationStatus: "pending",
        } as unknown as Provider;
      },
    });

  it("opens without fields in an error state", async () => {
    render(<ProviderForm provider={null} onClose={jest.fn()} />);
    expect(nameInput()).toHaveAttribute("aria-invalid", "false");
    expect(endpointInput()).toHaveAttribute("aria-invalid", "false");
    expect(submit()).toBeDisabled();
  });

  it("rejects a duplicate name and an endpoint that is not a URL", async () => {
    const user = userEvent.setup();
    render(<ProviderForm provider={null} onClose={jest.fn()} />);
    await user.click(nameInput());
    await user.paste("Anthropic Production");
    await user.click(endpointInput());
    await user.paste("not a url");
    await user.tab();

    expect(
      await screen.findByText("agentic.provider.validation.nameDuplicate")
    ).toBeInTheDocument();
    expect(
      screen.getByText("agentic.provider.validation.endpointUrl")
    ).toBeInTheDocument();
    expect(submit()).toBeDisabled();
  });

  // The footer button submits through form="provider-form"; jsdom has no
  // implicit (Enter) submission for it, which e2e providers.spec.ts covers.
  it("submits from the footer and closes once the server accepted it", async () => {
    expectCreates();
    const user = userEvent.setup();
    const onClose = jest.fn();
    render(<ProviderForm provider={null} onClose={onClose} />);

    await user.click(nameInput());
    await user.paste("  QA Provider ");
    await user.click(endpointInput());
    await user.paste("https://qa.example.com/v1");
    await waitFor(() => expect(submit()).toBeEnabled());
    fireEvent.click(submit());

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(created).toEqual([
      {
        name: "QA Provider",
        description: "",
        providerType: "anthropic",
        endpoint: "https://qa.example.com/v1",
      },
    ]);
  });

  it("stays open with the input when the server rejects the save", async () => {
    expectCreates();
    createStatus = 409;
    const user = userEvent.setup();
    const onClose = jest.fn();
    render(<ProviderForm provider={null} onClose={onClose} />);

    await user.click(nameInput());
    await user.paste("QA Provider");
    await user.click(endpointInput());
    await user.paste("https://qa.example.com/v1");
    await waitFor(() => expect(submit()).toBeEnabled());
    fireEvent.click(submit());

    await waitFor(() => expect(rejected).toBe(1));
    await waitFor(() => expect(submit()).toBeEnabled());
    expect(onClose).not.toHaveBeenCalled();
    expect(nameInput()).toHaveValue("QA Provider");
  });

  it("refuses a new name with no Latin letters or digits, such as a Japanese one", async () => {
    const user = userEvent.setup();
    render(<ProviderForm provider={null} onClose={jest.fn()} />);
    await user.click(nameInput());
    await user.paste("社内プロバイダー");
    await user.click(endpointInput());
    await user.paste("https://qa.example.com/v1");
    await user.tab();
    expect(
      await screen.findByText("agentic.common.nameNoLetters")
    ).toBeInTheDocument();
    expect(submit()).toBeDisabled();
  });

  it("shows an endpoint the Hub refuses on the endpoint field, not as a notification", async () => {
    recordAgenticWrites(server, "providers", {
      create: agenticError(
        500,
        'providers.agentic.konveyor.io "qa-provider" is invalid: spec.endpoint: Invalid value: "https://qa.example.com/v1": must use https on port 443'
      ),
    });
    const user = userEvent.setup();
    const onClose = jest.fn();
    render(<ProviderForm provider={null} onClose={onClose} />);
    await user.click(nameInput());
    await user.paste("QA Provider");
    await user.click(endpointInput());
    await user.paste("https://qa.example.com/v1");
    await waitFor(() => expect(submit()).toBeEnabled());
    fireEvent.click(submit());

    expect(
      await screen.findByText("must use https on port 443")
    ).toBeInTheDocument();
    expect(endpointInput()).toHaveAttribute("aria-invalid", "true");
    expect(onClose).not.toHaveBeenCalled();
  });

  // The Hub answers a taken resource name with 500 and the Kubernetes message.
  it("shows a name the Hub already has on the Name field and keeps the form open", async () => {
    recordAgenticWrites(server, "providers", {
      create: agenticError(
        500,
        'providers.agentic.konveyor.io "qa-provider" already exists'
      ),
    });
    const user = userEvent.setup();
    const onClose = jest.fn();
    render(<ProviderForm provider={null} onClose={onClose} />);

    await user.click(nameInput());
    await user.paste("QA Provider");
    await user.click(endpointInput());
    await user.paste("https://qa.example.com/v1");
    await waitFor(() => expect(submit()).toBeEnabled());
    fireEvent.click(submit());

    expect(
      await screen.findByText("agentic.provider.validation.nameDuplicate")
    ).toBeInTheDocument();
    expect(nameInput()).toHaveAttribute("aria-invalid", "true");
    // the taken name stays rejected, so the same create is not sent again
    expect(submit()).toBeDisabled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("puts the example endpoint in the helper text, not the placeholder", () => {
    render(<ProviderForm provider={null} onClose={jest.fn()} />);
    expect(endpointInput()).not.toHaveAttribute("placeholder");
    expect(
      screen.getByText("agentic.provider.endpointHelp")
    ).toBeInTheDocument();
  });

  it("warns that changes apply to the models of a verified provider in use", async () => {
    models = [modelUsing("m1", "1")];
    render(<ProviderForm provider={existing} onClose={jest.fn()} />);
    expect(
      await screen.findByText("agentic.provider.inUse")
    ).toBeInTheDocument();
    expect(screen.queryByText("agentic.provider.unreachableTitle")).toBeNull();
  });

  it("never looks unused while the models load or after they fail", async () => {
    stubAgenticError(server, "models", 500);
    render(<ProviderForm provider={existing} onClose={jest.fn()} />);
    expect(await screen.findByText("terms.loading")).toBeInTheDocument();
    expect(
      await screen.findByText(
        "agentic.provider.editUsageUnchecked",
        undefined,
        { timeout: 5000 }
      )
    ).toBeInTheDocument();
    expect(screen.queryByText("terms.loading")).toBeNull();
  });

  it("shows an unreachable provider's status, last verification and usage in one alert", async () => {
    models = [modelUsing("m1", "1")];
    render(
      <ProviderForm
        provider={{
          ...existing,
          verificationStatus: "unreachable",
          statusReason: "No response.",
          lastVerified: "2026-09-18T07:45:00Z",
        }}
        onClose={jest.fn()}
      />
    );
    expect(
      screen.getByText("agentic.provider.unreachableTitle")
    ).toBeInTheDocument();
    expect(
      screen.getByText("No response. agentic.provider.statusAlertAction")
    ).toBeInTheDocument();
    expect(
      await screen.findByText(
        "agentic.provider.lastVerified agentic.provider.inUse"
      )
    ).toBeInTheDocument();
    // One alert, titled by an h2 under the modal's h1.
    const titles = screen.getAllByRole("heading", { level: 2 });
    expect(titles).toHaveLength(1);
    expect(titles[0]).toHaveTextContent("agentic.provider.unreachableTitle");
  });

  it("omits the last verification when a pending provider has none", async () => {
    render(
      <ProviderForm
        provider={{
          ...existing,
          verificationStatus: "pending",
          statusReason: "In progress.",
        }}
        onClose={jest.fn()}
      />
    );
    expect(
      screen.getByText("agentic.provider.pendingTitle")
    ).toBeInTheDocument();
    // Only the reason, like the table: asking to fix the endpoint would
    // contradict "being verified".
    expect(screen.getByText("In progress.")).toBeInTheDocument();
    expect(screen.queryByText(/agentic.provider.statusAlertAction/)).toBeNull();
    expect(screen.queryByText(/agentic.provider.lastVerified/)).toBeNull();
  });
});
