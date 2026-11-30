import userEvent from "@testing-library/user-event";
import { BrowserRouter } from "react-router-dom";

import { ModelProjection, Provider } from "@app/agentic";
import {
  defaultReply,
  recordAgenticWrites,
  stubAgentic,
  stubAgenticError,
  stubAgenticPending,
} from "@app/test-config/agentic-stubs";
import { chooseFromMenu } from "@app/test-config/menu-keyboard";
import { render, screen, waitFor, within } from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import ProvidersPage from "./providers";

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

const modelOf = (id: string, name: string): ModelProjection => ({
  id,
  name,
  provider: { id: "p1", name: "Anthropic Production" },
  model: id,
  verificationStatus: "verified",
  isOrganizationDefault: false,
});

const useEndpoints = ({
  providers = [provider],
  models = [] as ModelProjection[] | "error" | "loading",
}) => {
  stubAgentic(server, {
    providers,
    models: Array.isArray(models) ? models : [],
  });
  if (models === "error") stubAgenticError(server, "models", 404);
  // A held read is answered after the test, so none outlives it.
  if (models === "loading") stubAgenticPending(server, "models");
};

/**
 * The page at `/providers` plus `search`. Its table state lives in the URL
 * and merges through document.location, so a browser router keeps the two
 * the same.
 */
const renderPage = (search = "") => {
  window.history.replaceState({}, "", `/providers${search}`);
  return render(
    <BrowserRouter>
      <ProvidersPage />
    </BrowserRouter>
  );
};

const providerRow = async () =>
  (await screen.findByText("Anthropic Production")).closest("tr")!;

describe("ProvidersPage", () => {
  beforeEach(() => {
    mockGrantedScopes.canWrite = true;
  });

  it("offers Create model provider in the empty state", async () => {
    useEndpoints({ providers: [] });
    renderPage();
    expect(
      await screen.findByText("agentic.provider.emptyDescription")
    ).toBeInTheDocument();
    const createButtons = screen.getAllByRole("button", {
      name: "agentic.provider.create",
    });
    expect(createButtons).toHaveLength(2);
    // only the toolbar button carries the id: element ids stay unique
    expect(
      createButtons.filter((button) => button.id === "create-provider")
    ).toHaveLength(1);
  });

  it("is read-only without the write scope", async () => {
    mockGrantedScopes.canWrite = false;
    useEndpoints({ providers: [] });
    renderPage();
    expect(
      await screen.findByText("agentic.provider.emptyReadOnly")
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "agentic.provider.create" })
    ).toBeNull();
  });

  it("names the row actions header, with one header per cell", async () => {
    useEndpoints({});
    renderPage();
    const row = await providerRow();
    const headers = screen.getAllByRole("columnheader");
    expect(headers[headers.length - 1]).toHaveAccessibleName(
      "actions.rowActions"
    );
    expect(screen.queryByLabelText("extra column after table data")).toBeNull();
    expect(within(row).getAllByRole("cell")).toHaveLength(headers.length);
  });

  it("hides row actions without the write scope", async () => {
    mockGrantedScopes.canWrite = false;
    useEndpoints({});
    renderPage();
    const row = await providerRow();
    expect(within(row).queryByRole("button")).toBeNull();
    // no empty actions column either
    expect(
      screen.queryByRole("columnheader", { name: "actions.rowActions" })
    ).toBeNull();
    expect(within(row).getAllByRole("cell")).toHaveLength(5);
  });

  it("reads its filters from the URL", async () => {
    useEndpoints({
      providers: [
        provider,
        {
          ...provider,
          id: "p2",
          name: "Internal Ollama",
          verificationStatus: "unreachable",
        },
      ],
    });
    renderPage(
      `?providers:filters=${encodeURIComponent(
        JSON.stringify({ status: ["unreachable"] })
      )}`
    );
    expect(await screen.findByText("Internal Ollama")).toBeInTheDocument();
    expect(screen.queryByText("Anthropic Production")).toBeNull();
  });

  it("names the only model that uses a provider, without a popover", async () => {
    useEndpoints({ models: [modelOf("m1", "Alpha")] });
    renderPage();
    const row = await providerRow();
    expect(await within(row).findByText("Alpha")).toBeInTheDocument();
    expect(
      within(row).queryByRole("button", {
        name: "agentic.provider.usedByModels",
      })
    ).toBeNull();
  });

  it("lists several models in a popover", async () => {
    const user = userEvent.setup();
    useEndpoints({ models: [modelOf("m2", "Zeta"), modelOf("m1", "Alpha")] });
    renderPage();
    const row = await providerRow();
    await user.click(
      await within(row).findByRole("button", {
        name: "agentic.provider.usedByModels",
      })
    );
    const popover = await screen.findByRole("dialog");
    expect(
      within(popover)
        .getAllByRole("listitem")
        .map((item) => item.textContent)
    ).toEqual(["Alpha", "Zeta"]);
  });

  it("shows a skeleton, and keeps Delete disabled, while the models load", async () => {
    const user = userEvent.setup();
    useEndpoints({ models: "loading" });
    renderPage();
    const row = await providerRow();
    expect(within(row).getByText("terms.loading")).toBeInTheDocument();
    expect(within(row).queryByText("agentic.provider.notUsed")).toBeNull();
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

  it("never reads Not used, or enables Delete, when the models could not be loaded", async () => {
    const user = userEvent.setup();
    useEndpoints({ models: "error" });
    renderPage();
    const row = await providerRow();
    await waitFor(() =>
      expect(
        within(row).getByText("agentic.common.unavailable")
      ).toBeInTheDocument()
    );
    expect(within(row).queryByText("agentic.provider.notUsed")).toBeNull();
    await user.click(within(row).getByRole("button", { name: "Kebab toggle" }));
    expect(
      screen.getByRole("menuitem", { name: "actions.delete" })
    ).toHaveAttribute("aria-disabled", "true");
  });

  describe("modals opened from the row kebab", () => {
    const kebabOf = async (name: string) =>
      within((await screen.findByText(name)).closest("tr")!).getByRole(
        "button",
        { name: "Kebab toggle" }
      );

    it("describes an edit by the provider's verification status", async () => {
      const user = userEvent.setup();
      useEndpoints({
        providers: [
          provider,
          {
            ...provider,
            id: "p2",
            name: "Unreachable Provider",
            verificationStatus: "unreachable",
          },
        ],
      });
      renderPage();

      // No alert says that saving verifies it again, so the description does.
      await chooseFromMenu(
        user,
        await kebabOf("Anthropic Production"),
        "actions.edit"
      );
      const verified = await screen.findByRole("dialog");
      expect(verified).toHaveAccessibleName("agentic.provider.edit");
      expect(verified).toHaveAccessibleDescription(
        "agentic.provider.editVerifiedDescription"
      );
      await user.keyboard("{Escape}");
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

      // The status alert already says it.
      await chooseFromMenu(
        user,
        await kebabOf("Unreachable Provider"),
        "actions.edit"
      );
      expect(await screen.findByRole("dialog")).toHaveAccessibleDescription(
        "agentic.provider.editDescription"
      );
    });

    it("returns focus to the row kebab when Edit or Delete closes", async () => {
      const user = userEvent.setup();
      useEndpoints({});
      renderPage();
      const toggle = await kebabOf("Anthropic Production");

      await chooseFromMenu(user, toggle, "actions.edit");
      await screen.findByRole("dialog");
      await user.keyboard("{Escape}");
      expect(toggle).toHaveFocus();
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

      await waitFor(() =>
        expect(
          within(toggle.closest("tr")!).getByText("agentic.provider.notUsed")
        ).toBeInTheDocument()
      );
      await chooseFromMenu(user, toggle, "actions.delete");
      await screen.findByRole("dialog");
      await user.keyboard("{Escape}");
      expect(toggle).toHaveFocus();
    });

    it("moves focus to Create once a delete is confirmed", async () => {
      const user = userEvent.setup();
      useEndpoints({});
      const writes = recordAgenticWrites(server, "providers", {
        delete: defaultReply,
      });
      renderPage();
      const toggle = await kebabOf("Anthropic Production");
      await waitFor(() =>
        expect(
          within(toggle.closest("tr")!).getByText("agentic.provider.notUsed")
        ).toBeInTheDocument()
      );

      await chooseFromMenu(user, toggle, "actions.delete");
      const dialog = await screen.findByRole("dialog");
      within(dialog).getByRole("button", { name: "actions.delete" }).focus();
      await user.keyboard("{Enter}");
      expect(
        screen.getByRole("button", { name: "agentic.provider.create" })
      ).toHaveFocus();
      await waitFor(() => expect(writes.delete).toEqual(["p1"]));
    });
  });
});
