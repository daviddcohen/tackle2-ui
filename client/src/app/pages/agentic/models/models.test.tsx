import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";

import { Agent, ModelProjection, Provider } from "@app/agentic";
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

const renderPage = () =>
  render(
    <MemoryRouter>
      <ModelsPage />
    </MemoryRouter>
  );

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

  it("offers no providers step without the Providers page", async () => {
    withCapabilities({ providers: false });
    useEndpoints({ providers: [] });
    renderPage();
    expect(
      await screen.findByText("agentic.model.emptyDescription")
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "agentic.model.goToProviders" })
    ).toBeNull();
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
  });
});
