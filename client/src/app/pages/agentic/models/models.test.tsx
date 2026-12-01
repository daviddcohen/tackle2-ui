import userEvent from "@testing-library/user-event";
import { rest } from "msw";
import { BrowserRouter } from "react-router-dom";

import { Agent, ModelProjection, Provider } from "@app/agentic";
import {
  HUB_AGENTIC_PATHS,
  PROPOSED_AGENTIC_PATHS,
} from "@app/api/rest/agentic/paths";
import {
  agenticError,
  defaultReply,
  recordAgenticWrites,
  stubAgentic,
  stubAgenticPending,
} from "@app/test-config/agentic-stubs";
import { withCapabilities } from "@app/test-config/capabilities";
import { chooseFromMenu } from "@app/test-config/menu-keyboard";
import { render, screen, waitFor, within } from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import ModelsPage from "./models";

// setupTests stubs useLocation; the list's URL state needs the real one.
jest.mock("react-router-dom", () => jest.requireActual("react-router-dom"));

const mockGrantedScopes = { canWrite: true };
jest.mock("@app/auth", () => ({
  ...jest.requireActual("@app/auth"),
  useHasSomeScopes: () => mockGrantedScopes.canWrite,
}));

const provider: Provider = {
  id: "p1",
  name: "Anthropic Production",
  providerType: "anthropic",
  endpoint: "https://api.anthropic.com/v1",
  verificationStatus: "verified",
};

const unusedModel: ModelProjection = {
  id: "m2",
  name: "Granite Code 20B",
  provider: { id: "p1", name: "Anthropic Production" },
  model: "granite-code-20b",
  verificationStatus: "verified",
  isOrganizationDefault: false,
};

/**
 * Serves the page's reads. A "loading" read is held until the returned
 * release (it then answers an empty list) or the end of the test.
 */
const useEndpoints = ({
  models = [] as ModelProjection[],
  providers = [provider] as Provider[] | "loading",
  agents = [] as Agent[] | "error" | "loading",
}) => {
  stubAgentic(server, {
    models,
    providers: providers === "loading" ? [] : providers,
    agents:
      agents === "error"
        ? agenticError(404)
        : agents === "loading"
          ? []
          : agents,
  });
  if (providers === "loading") return stubAgenticPending(server, "providers");
  if (agents === "loading") return stubAgenticPending(server, "agents");
  return () => {};
};

/**
 * The page at `/models` plus `search`. Its table state lives in the URL and
 * merges through document.location, so a browser router keeps the two the
 * same.
 */
const renderPage = (search = "") => {
  window.history.replaceState({}, "", `/models${search}`);
  return render(
    <BrowserRouter>
      <ModelsPage />
    </BrowserRouter>
  );
};

const defaultModel: ModelProjection = {
  ...unusedModel,
  id: "m1",
  name: "Claude Sonnet",
  isOrganizationDefault: true,
};

describe("ModelsPage", () => {
  beforeEach(() => {
    mockGrantedScopes.canWrite = true;
  });

  it("offers Create model in the empty state once a model provider exists", async () => {
    useEndpoints({});
    renderPage();
    expect(
      await screen.findByText("agentic.model.emptyDescription")
    ).toBeInTheDocument();
    const createButtons = screen.getAllByRole("button", {
      name: "agentic.model.create",
    });
    // the toolbar button and the empty state's next step, both enabled
    expect(createButtons).toHaveLength(2);
    createButtons.forEach((button) =>
      expect(button).not.toHaveAttribute("aria-disabled", "true")
    );
  });

  it("sends the user to model providers when there are none", async () => {
    useEndpoints({ providers: [] });
    renderPage();
    expect(
      await screen.findByText("agentic.model.emptyNoProviders")
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "agentic.model.goToProviders" })
    ).toHaveAttribute("href", "/providers");
    expect(
      screen.getByRole("button", { name: "agentic.model.create" })
    ).toHaveAttribute("aria-disabled", "true");
  });

  it("waits for the model providers before it offers a next step", async () => {
    const releaseRequest = useEndpoints({ providers: "loading" });
    renderPage();
    // Without the wait, the empty model list would offer "Create model" here.
    await expect(
      screen.findByText("agentic.model.emptyDescription", undefined, {
        timeout: 300,
      })
    ).rejects.toThrow();
    expect(screen.queryByText("agentic.model.emptyNoProviders")).toBeNull();

    releaseRequest(); // no model providers
    expect(
      await screen.findByText("agentic.model.emptyNoProviders")
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "agentic.model.create" })
    ).toHaveAttribute("aria-disabled", "true");
  });

  it("is read-only without the models write scope", async () => {
    mockGrantedScopes.canWrite = false;
    useEndpoints({ providers: [] });
    renderPage();
    expect(
      await screen.findByText("agentic.model.emptyReadOnly")
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "agentic.model.create" })
    ).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("sorts by Status, like the Model providers page", async () => {
    const user = userEvent.setup();
    useEndpoints({
      models: [
        {
          ...unusedModel,
          id: "m1",
          name: "Alpha",
          verificationStatus: "verified",
        },
        {
          ...unusedModel,
          id: "m3",
          name: "Beta",
          verificationStatus: "pending",
        },
      ],
    });
    renderPage();
    await screen.findByText("Alpha");
    const names = () =>
      screen
        .getAllByRole("row")
        .slice(1)
        .map((row) => within(row).getAllByRole("cell")[0].textContent);
    expect(names()).toEqual(["Alpha", "Beta"]);
    await user.click(
      within(
        screen.getByRole("columnheader", { name: "agentic.model.status" })
      ).getByRole("button")
    );
    expect(names()).toEqual(["Beta", "Alpha"]);
    // the sort is kept in the URL
    expect(
      new URLSearchParams(window.location.search).get("models:sortColumn")
    ).toBe("status");
  });

  it("reads its filters from the URL", async () => {
    useEndpoints({ models: [unusedModel, defaultModel] });
    renderPage(
      `?models:filters=${encodeURIComponent(
        JSON.stringify({ name: ["Granite"] })
      )}`
    );
    expect(await screen.findByText("Granite Code 20B")).toBeInTheDocument();
    expect(screen.queryByText("Claude Sonnet")).toBeNull();
  });

  // A create needs a credential the Hub stores (modelCredentials) and the
  // endpoint of a Provider (providers); with both on, the first test offers it.
  it.each([
    ["Provider resources", { providers: false }],
    ["Hub credentials", { modelCredentials: false }],
    [
      "Provider resources or Hub credentials",
      { providers: false, modelCredentials: false },
    ],
  ])(
    "offers no Create model, and no providers step, without %s",
    async (_, off) => {
      withCapabilities(off);
      useEndpoints({ providers: [] });
      renderPage();
      expect(
        await screen.findByText("agentic.model.emptyReadOnly")
      ).toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "agentic.model.create" })
      ).toBeNull();
      expect(
        screen.queryByRole("link", { name: "agentic.model.goToProviders" })
      ).toBeNull();
    }
  );

  it("still edits and deletes models without Hub credentials", async () => {
    const user = userEvent.setup();
    withCapabilities({ modelCredentials: false });
    useEndpoints({ models: [unusedModel] });
    renderPage();
    const row = (await screen.findByText("Granite Code 20B")).closest("tr")!;
    expect(
      screen.queryByRole("button", { name: "agentic.model.create" })
    ).toBeNull();
    await user.click(within(row).getByRole("button", { name: "Kebab toggle" }));
    expect(
      screen.getByRole("menuitem", { name: "actions.edit" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("menuitem", { name: "actions.delete" })
    ).toBeInTheDocument();
  });

  it("describes the Default label with its tooltip when it is focused", async () => {
    const user = userEvent.setup();
    useEndpoints({ models: [defaultModel] });
    renderPage();
    const label = await screen.findByText("agentic.model.defaultLabel");
    const focusable = label.closest<HTMLElement>('[tabindex="0"]')!;
    await user.tab();
    while (document.activeElement !== focusable) await user.tab();
    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      "agentic.model.defaultTooltip"
    );
    expect(focusable).toHaveAccessibleDescription(
      "agentic.model.defaultTooltip"
    );
  });

  it("hides the Default label and Set as default without an organization default (defaultModel off)", async () => {
    const user = userEvent.setup();
    withCapabilities({ defaultModel: false });
    useEndpoints({ models: [defaultModel] });
    renderPage();
    const row = (await screen.findByText("Claude Sonnet")).closest("tr")!;
    expect(within(row).queryByText("agentic.model.defaultLabel")).toBeNull();
    await waitFor(() =>
      expect(within(row).getByText("agentic.model.notUsed")).toBeInTheDocument()
    );
    await user.click(within(row).getByRole("button", { name: "Kebab toggle" }));
    expect(
      screen.queryByRole("menuitem", { name: "agentic.model.setDefault" })
    ).toBeNull();
    // nothing is the default, so nothing blocks the delete
    expect(
      screen.getByRole("menuitem", { name: "actions.delete" })
    ).not.toHaveAttribute("aria-disabled", "true");
  });

  it("names a runtime provider by its catalog label without Provider resources", async () => {
    withCapabilities({ providers: false });
    useEndpoints({
      models: [
        { ...unusedModel, provider: { id: "openai", name: "openai" } },
        {
          ...defaultModel,
          provider: { id: "custom_gateway", name: "custom_gateway" },
        },
        // the controller reads "-" as "_" (its own samples use these)
        {
          ...unusedModel,
          id: "m3",
          name: "Bedrock model",
          provider: { id: "aws-bedrock", name: "aws-bedrock" },
        },
        {
          ...unusedModel,
          id: "m4",
          name: "Vertex model",
          provider: { id: "gcp-vertex-ai", name: "gcp-vertex-ai" },
        },
      ],
    });
    renderPage();
    const providerOf = async (name: string) =>
      within((await screen.findByText(name)).closest("tr")!).getAllByRole(
        "cell"
      )[1];
    expect(await providerOf("Granite Code 20B")).toHaveTextContent(
      "agentic.model.providerCatalog.openai"
    );
    expect(await providerOf("Claude Sonnet")).toHaveTextContent(
      "custom_gateway"
    );
    expect(await providerOf("Bedrock model")).toHaveTextContent(
      "agentic.model.providerCatalog.aws_bedrock"
    );
    expect(await providerOf("Vertex model")).toHaveTextContent(
      "agentic.model.providerCatalog.gcp_vertex_ai"
    );
  });

  it("shows a model whose provider the Hub does not probe as Not verified, and usable", async () => {
    withCapabilities({ providers: false });
    useEndpoints({
      models: [
        {
          ...unusedModel,
          name: "Bedrock model",
          provider: { id: "aws-bedrock", name: "aws-bedrock" },
          verificationStatus: "notVerified",
          statusReason:
            'Provider "aws-bedrock" has no OpenAI-compatible /v1/models to probe; endpoint and credentials are unverified',
        },
      ],
    });
    renderPage();
    const row = (await screen.findByText("Bedrock model")).closest("tr")!;
    expect(
      within(row).getByText("agentic.verificationStatus.notVerified")
    ).toBeInTheDocument();
    expect(
      within(row).queryByText("agentic.verificationStatus.verified")
    ).toBeNull();
    expect(row).toHaveTextContent(
      'Provider "aws-bedrock" has no OpenAI-compatible /v1/models to probe; endpoint and credentials are unverified. agentic.model.notVerifiedEffect'
    );
  });

  it("names the row actions header, with one header per cell", async () => {
    useEndpoints({ models: [unusedModel] });
    renderPage();
    const row = (await screen.findByText("Granite Code 20B")).closest("tr")!;
    const headers = screen.getAllByRole("columnheader");
    expect(headers[headers.length - 1]).toHaveAccessibleName(
      "actions.rowActions"
    );
    expect(screen.queryByLabelText("extra column after table data")).toBeNull();
    expect(within(row).getAllByRole("cell")).toHaveLength(headers.length);
  });

  it("hides row actions without the models write scope", async () => {
    mockGrantedScopes.canWrite = false;
    useEndpoints({ models: [unusedModel] });
    renderPage();
    const row = (await screen.findByText("Granite Code 20B")).closest("tr")!;
    expect(within(row).queryByRole("button")).toBeNull();
    // no empty actions column either
    expect(
      screen.queryByRole("columnheader", { name: "actions.rowActions" })
    ).toBeNull();
    expect(within(row).getAllByRole("cell")).toHaveLength(5);
  });

  it("counts every Agent that names the model: a second gateway, or one the Agents list leaves out", async () => {
    const user = userEvent.setup();
    useEndpoints({ models: [defaultModel, unusedModel] });
    // The Hub's whole Agents list, unfiltered: kubectl-agent has no managed label.
    server.use(
      rest.get(`*${HUB_AGENTIC_PATHS.agents}`, (req, res, ctx) =>
        req.url.searchParams.has("filter")
          ? undefined
          : res(
              ctx.json([
                {
                  metadata: {
                    name: "two-gateways",
                    labels: { "konveyor.io/managed": "true" },
                  },
                  spec: {
                    image: "agent",
                    gateways: [{ ref: "m1" }, { ref: "m2" }],
                  },
                },
                {
                  metadata: { name: "kubectl-agent" },
                  spec: { image: "agent", gateways: [{ ref: "m2" }] },
                },
              ])
            )
      )
    );
    renderPage();
    const row = (await screen.findByText("Granite Code 20B")).closest("tr")!;
    await user.click(
      await within(row).findByRole("button", {
        name: "agentic.model.usedByAgents",
      })
    );
    // A listed Agent links to its page; the other is plain text.
    expect(
      await screen.findByRole("link", { name: "two-gateways" })
    ).toHaveAttribute("href", "/agents/two-gateways");
    expect(screen.getByText("kubectl-agent")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "kubectl-agent" })).toBeNull();

    await user.click(within(row).getByRole("button", { name: "Kebab toggle" }));
    const deleteItem = screen.getByRole("menuitem", { name: "actions.delete" });
    expect(deleteItem).toHaveAttribute("aria-disabled", "true");
    expect(deleteItem).toHaveAccessibleDescription("agentic.model.deleteInUse");
  });

  it("never reads Not used, or enables Delete, when the agents could not be loaded", async () => {
    const user = userEvent.setup();
    useEndpoints({ models: [unusedModel], agents: "error" });
    renderPage();
    const row = (await screen.findByText("Granite Code 20B")).closest("tr")!;
    await waitFor(() =>
      expect(
        within(row).getByText("agentic.common.unavailable")
      ).toBeInTheDocument()
    );
    expect(within(row).queryByText("agentic.model.notUsed")).toBeNull();

    await user.click(within(row).getByRole("button", { name: "Kebab toggle" }));
    expect(
      screen.getByRole("menuitem", { name: "actions.delete" })
    ).toHaveAttribute("aria-disabled", "true");
  });

  it("shows a skeleton, and keeps Delete disabled, while the agents load", async () => {
    const user = userEvent.setup();
    useEndpoints({ models: [unusedModel], agents: "loading" });
    renderPage();
    const row = (await screen.findByText("Granite Code 20B")).closest("tr")!;
    expect(within(row).getByText("terms.loading")).toBeInTheDocument();
    expect(within(row).queryByText("agentic.model.notUsed")).toBeNull();

    await user.click(within(row).getByRole("button", { name: "Kebab toggle" }));
    const deleteItem = screen.getByRole("menuitem", { name: "actions.delete" });
    expect(deleteItem).toHaveAttribute("aria-disabled", "true");
    // The reason is the item's description and its tooltip on hover.
    expect(deleteItem).toHaveAccessibleDescription(
      "agentic.common.usageUnchecked"
    );
    await user.hover(deleteItem);
    expect(
      await screen.findByText("agentic.common.usageUnchecked", {
        selector: '[role="tooltip"] *',
      })
    ).toBeInTheDocument();
  });

  it("enables Delete for an unused model once the agents are known", async () => {
    const user = userEvent.setup();
    useEndpoints({ models: [unusedModel] });
    renderPage();
    const row = (await screen.findByText("Granite Code 20B")).closest("tr")!;
    await waitFor(() =>
      expect(within(row).getByText("agentic.model.notUsed")).toBeInTheDocument()
    );
    await user.click(within(row).getByRole("button", { name: "Kebab toggle" }));
    expect(
      screen.getByRole("menuitem", { name: "actions.delete" })
    ).not.toHaveAttribute("aria-disabled", "true");
  });

  describe("modals opened from the row kebab", () => {
    /** The unused model's row kebab, once Delete is enabled. */
    const unusedModelKebab = async () => {
      const row = (await screen.findByText("Granite Code 20B")).closest("tr")!;
      await waitFor(() =>
        expect(
          within(row).getByText("agentic.model.notUsed")
        ).toBeInTheDocument()
      );
      return within(row).getByRole("button", { name: "Kebab toggle" });
    };

    // A Hub without Provider resources does not serve the route, so neither
    // the list nor the form may ask for it.
    it("sends no Provider request without Provider resources, on the list or in the Edit form", async () => {
      withCapabilities({ providers: false });
      const providerRequests: string[] = [];
      const seen: string[] = [];
      const record = (req: { url: URL }) => {
        seen.push(req.url.pathname);
        if (req.url.pathname.startsWith(PROPOSED_AGENTIC_PATHS.providers)) {
          providerRequests.push(req.url.pathname);
        }
      };
      server.events.on("request:start", record);
      try {
        const user = userEvent.setup();
        useEndpoints({
          models: [
            {
              ...unusedModel,
              provider: { id: "anthropic", name: "anthropic" },
            },
          ],
        });
        renderPage();
        await chooseFromMenu(user, await unusedModelKebab(), "actions.edit");
        const dialog = await screen.findByRole("dialog");
        expect(
          within(dialog).getByRole("combobox", {
            name: "agentic.model.provider",
          })
        ).toHaveValue("agentic.model.providerCatalog.anthropic");
        // the form's own reads (the credential list) have started, and any
        // providers read would have started with them
        await waitFor(() => expect(seen).toContain("/hub/identities"));
        expect(providerRequests).toEqual([]);
      } finally {
        server.events.removeListener("request:start", record);
      }
    });

    it("is named and described by the form's title and description", async () => {
      const user = userEvent.setup();
      useEndpoints({ models: [unusedModel] });
      renderPage();
      await chooseFromMenu(user, await unusedModelKebab(), "actions.edit");
      const dialog = await screen.findByRole("dialog");
      expect(dialog).toHaveAccessibleName("agentic.model.edit");
      expect(dialog).toHaveAccessibleDescription(
        "agentic.model.editDescription"
      );
    });

    // Setting the default answers nothing; the label moves when the list
    // is read again.
    it("sets another model as the default with one request, and the label follows the list", async () => {
      const user = userEvent.setup();
      useEndpoints({});
      const writes = recordAgenticWrites(server, "models", {
        setDefault: defaultReply,
      });
      stubAgentic(server, {
        models: () => {
          const current = writes.setDefault.at(-1) ?? defaultModel.id;
          return [defaultModel, unusedModel].map((m) => ({
            ...m,
            isOrganizationDefault: m.id === current,
          }));
        },
      });
      renderPage();
      const rowOf = async (name: string) =>
        (await screen.findByText(name)).closest("tr")!;
      expect(
        within(await rowOf("Claude Sonnet")).getByText(
          "agentic.model.defaultLabel"
        )
      ).toBeInTheDocument();

      await chooseFromMenu(
        user,
        await unusedModelKebab(),
        "agentic.model.setDefault"
      );
      const dialog = await screen.findByRole("dialog");
      await user.click(
        within(dialog).getByRole("button", { name: "agentic.model.setDefault" })
      );

      await waitFor(async () =>
        expect(
          within(await rowOf("Granite Code 20B")).getByText(
            "agentic.model.defaultLabel"
          )
        ).toBeInTheDocument()
      );
      expect(
        within(await rowOf("Claude Sonnet")).queryByText(
          "agentic.model.defaultLabel"
        )
      ).toBeNull();
      expect(writes.setDefault).toEqual(["m2"]);
    });

    it("returns focus to the row kebab when Edit, Set as default or Delete closes", async () => {
      const user = userEvent.setup();
      useEndpoints({ models: [unusedModel] });
      renderPage();
      const toggle = await unusedModelKebab();
      for (const item of [
        "actions.edit",
        "agentic.model.setDefault",
        "actions.delete",
      ]) {
        await chooseFromMenu(user, toggle, item);
        await screen.findByRole("dialog");
        await user.keyboard("{Escape}");
        expect(toggle).toHaveFocus();
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      }
    });

    it("moves focus to Create model once a delete is confirmed", async () => {
      const user = userEvent.setup();
      useEndpoints({ models: [unusedModel] });
      const writes = recordAgenticWrites(server, "models", {
        delete: defaultReply,
      });
      renderPage();
      await chooseFromMenu(user, await unusedModelKebab(), "actions.delete");
      const dialog = await screen.findByRole("dialog");
      within(dialog).getByRole("button", { name: "actions.delete" }).focus();
      await user.keyboard("{Enter}");
      expect(
        screen.getByRole("button", { name: "agentic.model.create" })
      ).toHaveFocus();
      await waitFor(() => expect(writes.delete).toEqual(["m2"]));
    });

    // Where a create cannot succeed there is no Create button, so the shared
    // delete hook falls back to the page heading.
    it("moves focus to the page heading once a delete is confirmed where Create is not offered", async () => {
      withCapabilities({ providers: false });
      const user = userEvent.setup();
      useEndpoints({ models: [unusedModel] });
      const writes = recordAgenticWrites(server, "models", {
        delete: defaultReply,
      });
      renderPage();
      await chooseFromMenu(user, await unusedModelKebab(), "actions.delete");
      const dialog = await screen.findByRole("dialog");
      expect(
        screen.queryByRole("button", { name: "agentic.model.create" })
      ).toBeNull();
      within(dialog).getByRole("button", { name: "actions.delete" }).focus();
      await user.keyboard("{Enter}");
      expect(
        screen.getByRole("heading", { level: 1, name: "agentic.model.title" })
      ).toHaveFocus();
      await waitFor(() => expect(writes.delete).toEqual(["m2"]));
    });
  });
});
