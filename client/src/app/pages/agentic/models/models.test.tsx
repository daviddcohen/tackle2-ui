import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw/http";
import { BrowserRouter } from "react-router";

import { ModelProjection, Provider } from "@app/agentic";
import { HUB_AGENTIC_PATHS } from "@app/api/rest/agentic/paths";
import {
  type AgenticFixtures,
  agenticError,
  defaultReply,
  recordAgenticWrites,
  stopListReads,
  stubAgentic,
} from "@app/test-config/agentic-stubs";
import { withCapabilities } from "@app/test-config/capabilities";
import { chooseFromMenu } from "@app/test-config/menu-keyboard";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import ModelsPage from "./models";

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
  endpoint: "https://api.anthropic.com",
  verificationStatus: "verified",
};

const granite: ModelProjection = {
  id: "m2",
  name: "Granite Code 20B",
  provider: { id: "p1", name: "Anthropic Production" },
  model: "granite-code-20b",
  verificationStatus: "verified",
  isOrganizationDefault: false,
};

const defaultModel: ModelProjection = {
  ...granite,
  id: "m1",
  name: "Claude Sonnet",
  isOrganizationDefault: true,
};

const renderPage = (
  fixtures: Pick<AgenticFixtures, "models" | "providers" | "agents">
) => {
  stubAgentic(server, {
    models: [],
    providers: [provider],
    agents: [],
    ...fixtures,
  });
  window.history.replaceState({}, "", "/models");
  // The table's state merges through document.location: a browser router.
  return render(
    <BrowserRouter>
      <ModelsPage />
    </BrowserRouter>
  );
};

/**
 * Two agents that use the model. The Agents list leaves out kubectl-agent,
 * which has no managed label: the Hub gives it on the unfiltered list only.
 */
const serveAgentsUsing = (modelId: string) =>
  server.use(
    http.get(`*${HUB_AGENTIC_PATHS.agents}`, ({ request }) =>
      new URL(request.url).searchParams.has("filter")
        ? undefined
        : HttpResponse.json([
            {
              metadata: {
                name: "two-gateways",
                labels: { "konveyor.io/managed": "true" },
              },
              spec: {
                image: "agent",
                gateways: [{ ref: "other" }, { ref: modelId }],
              },
            },
            {
              metadata: { name: "kubectl-agent" },
              spec: { image: "agent", gateways: [{ ref: modelId }] },
            },
          ])
    )
  );

const rowOf = async (name: string) =>
  (await screen.findByText(name)).closest("tr")!;
const kebabOf = async (name: string) =>
  within(await rowOf(name)).getByRole("button", {
    name: "actions.rowActionsFor",
  });
/** Opens a model's row menu and gives its Delete. */
const openDelete = async (name: string) => {
  await userEvent.click(await kebabOf(name));
  return screen.getByRole("menuitem", { name: "actions.delete" });
};
/** Waits until the page knows that no agent uses the model. */
const untilUnused = async (name: string) =>
  within(await rowOf(name)).findByText("terms.none");

describe("ModelsPage", () => {
  beforeEach(() => {
    mockGrantedScopes.canWrite = true;
  });

  it("offers Create model when there are none", async () => {
    renderPage({});
    expect(
      await screen.findByText("agentic.model.emptyDescription")
    ).toBeInTheDocument();
    // In the toolbar and in the empty state.
    const create = screen.getAllByRole("button", {
      name: "agentic.model.create",
    });
    expect(create).toHaveLength(2);
    expect(create[0]).not.toHaveAttribute("aria-disabled", "true");
  });

  it("sends the user to the model providers when there are none", async () => {
    renderPage({ providers: [] });
    expect(
      await screen.findByRole("link", { name: "agentic.model.goToProviders" })
    ).toHaveAttribute("href", "/providers");
    expect(
      screen.getByRole("button", { name: "agentic.model.create" })
    ).toHaveAttribute("aria-disabled", "true");
  });

  it("says that the models could not be read", async () => {
    renderPage({ models: agenticError(403) });
    expect(
      await screen.findByText("agentic.fetchError.title")
    ).toBeInTheDocument();
  });

  it("offers no actions without the write scope", async () => {
    mockGrantedScopes.canWrite = false;
    renderPage({ models: [granite] });
    const row = await rowOf("Granite Code 20B");
    expect(within(row).queryByRole("button")).toBeNull();
    expect(
      screen.queryByRole("button", { name: "agentic.model.create" })
    ).toBeNull();
  });

  it("without `providers` and `defaultModel`, offers Edit and Delete, but no Create and no default", async () => {
    withCapabilities({ providers: false, defaultModel: false });
    renderPage({
      models: [
        {
          ...defaultModel,
          provider: { id: "aws-bedrock", name: "aws-bedrock" },
          isRuntimeProvider: true,
        },
      ],
    });
    await untilUnused("Claude Sonnet");
    expect(
      screen.getByText("agentic.provider.types.aws_bedrock")
    ).toBeInTheDocument();
    expect(screen.queryByText("agentic.model.defaultLabel")).toBeNull();
    expect(
      screen.queryByRole("button", { name: "agentic.model.create" })
    ).toBeNull();
    expect(await openDelete("Claude Sonnet")).not.toHaveAttribute(
      "aria-disabled",
      "true"
    );
    expect(
      screen.getAllByRole("menuitem").map((item) => item.textContent)
    ).toEqual(["actions.edit", "actions.delete"]);
  });

  it("says why a model is not verified, or where to fix one that is unreachable", async () => {
    renderPage({
      models: [
        {
          ...granite,
          verificationStatus: "notVerified",
          statusReason: "no OpenAI-compatible /v1/models to probe",
        },
        {
          ...granite,
          id: "m3",
          name: "Unreachable model",
          verificationStatus: "unreachable",
          statusReason: "No response",
        },
      ],
    });
    // In the product's words, not the controller's.
    for (const [name, status, reason] of [
      ["Granite Code 20B", "notVerified", "agentic.model.notVerifiedEffect"],
      [
        "Unreachable model",
        "unreachable",
        "No response. agentic.model.unreachableEffect",
      ],
    ]) {
      await userEvent.click(
        within(await rowOf(name)).getByRole("button", {
          name: `agentic.verificationStatus.${status}`,
        })
      );
      expect(await screen.findByText(reason)).toBeInTheDocument();
      expect(screen.queryByText(/v1\/models/)).toBeNull();
    }
    // Only a verified model can become the default.
    await openDelete("Unreachable model");
    const setDefault = screen.getByRole("menuitem", {
      name: "agentic.model.setDefault",
    });
    expect(setDefault).toHaveAttribute("aria-disabled", "true");
    expect(setDefault).toHaveAccessibleDescription(
      "agentic.model.setDefaultUnverified"
    );
  });

  it("blocks Delete while an agent uses the model, even one missing from the Agents list", async () => {
    renderPage({ models: [granite] });
    serveAgentsUsing("m2");
    await userEvent.click(
      await within(await rowOf("Granite Code 20B")).findByRole("button", {
        name: "agentic.model.usedByAgents",
      })
    );
    expect(
      await screen.findByRole("link", { name: "two-gateways" })
    ).toHaveAttribute("href", "/agents/two-gateways");
    expect(screen.getByText("kubectl-agent")).toBeInTheDocument();

    const deleteItem = await openDelete("Granite Code 20B");
    expect(deleteItem).toHaveAttribute("aria-disabled", "true");
    expect(deleteItem).toHaveAccessibleDescription("agentic.model.deleteInUse");
  });

  it("blocks Delete when the agents could not be read", async () => {
    renderPage({ models: [granite], agents: agenticError(404) });
    expect(
      await screen.findByText("agentic.common.unavailable")
    ).toBeInTheDocument();
    expect(await openDelete("Granite Code 20B")).toHaveAttribute(
      "aria-disabled",
      "true"
    );
  });

  it("deletes the model that its confirmation names", async () => {
    renderPage({ models: [granite, defaultModel] });
    const writes = recordAgenticWrites(server, "models", {
      delete: defaultReply,
    });
    await untilUnused("Granite Code 20B");
    await userEvent.click(await openDelete("Granite Code 20B"));
    await userEvent.click(
      within(await screen.findByRole("dialog")).getByRole("button", {
        name: "actions.delete",
      })
    );
    await waitFor(() => expect(writes.delete).toEqual(["m2"]));
  });

  it("sets another model as the default, which then cannot be deleted", async () => {
    renderPage({ models: [defaultModel, granite] });
    const writes = recordAgenticWrites(server, "models", {
      setDefault: defaultReply,
    });
    stubAgentic(server, {
      models: () =>
        [defaultModel, granite].map((model) => ({
          ...model,
          isOrganizationDefault: model.id === (writes.setDefault[0] ?? "m1"),
        })),
    });
    const user = userEvent.setup();
    await chooseFromMenu(
      user,
      await kebabOf("Granite Code 20B"),
      "agentic.model.setDefault"
    );
    await user.click(
      within(await screen.findByRole("dialog")).getByRole("button", {
        name: "agentic.model.setDefault",
      })
    );
    expect(
      await within(await rowOf("Granite Code 20B")).findByText(
        "agentic.model.defaultLabel"
      )
    ).toBeInTheDocument();
    expect(screen.getAllByText("agentic.model.defaultLabel")).toHaveLength(1);
    expect(writes.setDefault).toEqual(["m2"]);

    await untilUnused("Granite Code 20B");
    expect(await openDelete("Granite Code 20B")).toHaveAccessibleDescription(
      "agentic.model.deleteDefault"
    );
  });

  it("keeps the first of two saves when the list was not read in between", async () => {
    const user = userEvent.setup();
    renderPage({ models: [granite] });
    const writes = recordAgenticWrites(server, "models", {
      update: defaultReply,
    });
    const save = async (field: string, text: string) => {
      await chooseFromMenu(
        user,
        await kebabOf("Granite Code 20B"),
        "actions.edit"
      );
      const dialog = await screen.findByRole("dialog");
      const input = within(dialog).getByRole("textbox", { name: field });
      await user.clear(input);
      await user.type(input, text);
      const button = within(dialog).getByRole("button", {
        name: "actions.save",
      });
      await waitFor(() => expect(button).toBeEnabled());
      stopListReads(server, "/hub/agentic/gateways", "failed");
      fireEvent.click(button);
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    };
    await save("terms.description", "New description");
    await save("terms.name", "Granite Code 20B v2");
    expect(writes.update[1]).toMatchObject({
      name: "Granite Code 20B v2",
      description: "New description",
    });
  });

  it("says that a save verifies the model again only once its model ID changed", async () => {
    withCapabilities({ providers: false });
    const user = userEvent.setup();
    renderPage({ models: [granite] });
    await chooseFromMenu(
      user,
      await kebabOf("Granite Code 20B"),
      "actions.edit"
    );
    const dialog = await screen.findByRole("dialog");
    await user.type(
      within(dialog).getByRole("textbox", { name: /terms.name/ }),
      " v2"
    );
    expect(dialog).not.toHaveAccessibleDescription();
    await user.type(
      within(dialog).getByRole("textbox", { name: /agentic.model.modelId/ }),
      "-instruct"
    );
    await waitFor(() =>
      expect(dialog).toHaveAccessibleDescription(
        "agentic.model.editDescription"
      )
    );
  });
});
