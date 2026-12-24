import userEvent from "@testing-library/user-event";
import { BrowserRouter } from "react-router";

import { ModelProjection, Provider } from "@app/agentic";
import {
  type AgenticFixtures,
  agenticError,
  defaultReply,
  recordAgenticWrites,
  stopListReads,
  stubAgentic,
} from "@app/test-config/agentic-stubs";
import { chooseFromMenu } from "@app/test-config/menu-keyboard";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import ProvidersPage from "./providers";

// setupTests stubs useLocation; the list's URL state needs the real one.
jest.mock("react-router", () => jest.requireActual("react-router"));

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
  credential: { id: 1, name: "Anthropic key" },
  verificationStatus: "verified",
};
const model: ModelProjection = {
  id: "m1",
  name: "Claude Sonnet",
  provider: { id: "p1", name: "Anthropic Production" },
  model: "claude-sonnet",
  verificationStatus: "verified",
  isOrganizationDefault: false,
};

const renderPage = (
  fixtures: Pick<AgenticFixtures, "providers" | "models"> = {}
) => {
  stubAgentic(server, { providers: [provider], models: [], ...fixtures });
  window.history.replaceState({}, "", "/providers");
  // The table's state merges through document.location: a browser router.
  return render(
    <BrowserRouter>
      <ProvidersPage />
    </BrowserRouter>
  );
};

const providerRow = async () =>
  (await screen.findByText("Anthropic Production")).closest("tr")!;
const kebab = async () =>
  within(await providerRow()).getByRole("button", {
    name: "actions.rowActionsFor",
  });
/** Opens the provider's row menu and gives its Delete. */
const openDelete = async () => {
  await userEvent.click(await kebab());
  return screen.getByRole("menuitem", { name: "actions.delete" });
};

describe("ProvidersPage", () => {
  beforeEach(() => {
    mockGrantedScopes.canWrite = true;
  });

  it("opens the Create form from the empty state", async () => {
    renderPage({ providers: [] });
    await screen.findByText("agentic.provider.emptyDescription");
    const [, create] = screen.getAllByRole("button", {
      name: "agentic.provider.create",
    });
    await userEvent.click(create);
    expect(
      await screen.findByRole("dialog", { name: "agentic.provider.create" })
    ).toBeInTheDocument();
  });

  it("says that the providers could not be read", async () => {
    renderPage({ providers: agenticError(403) });
    expect(
      await screen.findByText("agentic.fetchError.title")
    ).toBeInTheDocument();
  });

  it("offers no actions without the write scope", async () => {
    mockGrantedScopes.canWrite = false;
    renderPage();
    expect(within(await providerRow()).queryByRole("button")).toBeNull();
    expect(
      screen.queryByRole("button", { name: "agentic.provider.create" })
    ).toBeNull();
  });

  it("shows a provider's endpoint, and why it is unreachable", async () => {
    renderPage({
      providers: [
        {
          ...provider,
          verificationStatus: "unreachable",
          statusReason: "No response",
        },
      ],
    });
    const row = await providerRow();
    expect(row).toHaveTextContent("https://api.anthropic.com/v1");
    await userEvent.click(
      within(row).getByRole("button", {
        name: "agentic.verificationStatus.unreachable",
      })
    );
    expect(
      await screen.findByText("No response. agentic.provider.unreachableEffect")
    ).toBeInTheDocument();
  });

  it("names the models that use a provider, and blocks its Delete", async () => {
    renderPage({ models: [model] });
    await userEvent.click(
      await within(await providerRow()).findByRole("button", {
        name: "agentic.provider.usedByModels",
      })
    );
    expect(await screen.findByRole("dialog")).toHaveTextContent(
      "Claude Sonnet"
    );
    const deleteItem = await openDelete();
    expect(deleteItem).toHaveAttribute("aria-disabled", "true");
    expect(deleteItem).toHaveAccessibleDescription(
      "agentic.provider.deleteInUse"
    );
  });

  it("blocks Delete when the models could not be read", async () => {
    renderPage({ models: agenticError(404) });
    expect(
      await screen.findByText("agentic.common.unavailable")
    ).toBeInTheDocument();
    const deleteItem = await openDelete();
    expect(deleteItem).toHaveAttribute("aria-disabled", "true");
    expect(deleteItem).toHaveAccessibleDescription(
      "agentic.common.usageUnchecked"
    );
  });

  it("deletes the provider that its confirmation names", async () => {
    renderPage({ providers: [provider, { ...provider, id: "p2", name: "B" }] });
    const writes = recordAgenticWrites(server, "providers", {
      delete: defaultReply,
    });
    await within(await providerRow()).findByText("terms.none");
    await userEvent.click(await openDelete());
    await userEvent.click(
      within(await screen.findByRole("dialog")).getByRole("button", {
        name: "actions.delete",
      })
    );
    await waitFor(() => expect(writes.delete).toEqual(["p1"]));
  });

  it("keeps the first of two saves when the list was not read in between", async () => {
    const user = userEvent.setup();
    renderPage();
    const writes = recordAgenticWrites(server, "providers", {
      update: defaultReply,
    });
    const save = async (field: RegExp, text: string) => {
      await chooseFromMenu(user, await kebab(), "actions.edit");
      const dialog = await screen.findByRole("dialog");
      await user.type(
        within(dialog).getByRole("textbox", { name: field }),
        text
      );
      const button = within(dialog).getByRole("button", {
        name: "actions.save",
      });
      await waitFor(() => expect(button).toBeEnabled());
      stopListReads(server, "/hub/agentic/providers", "failed");
      fireEvent.click(button);
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    };
    await save(/terms.description/, "New description");
    await save(/terms.name/, " EU");
    expect(writes.update[1]).toMatchObject({
      description: "New description",
      name: "Anthropic Production EU",
    });
  });
});
