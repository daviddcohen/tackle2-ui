import { RenameNotSupportedError } from "@app/agentic";
import type { ProviderResource } from "@app/api/agentic/proposed";
import { withCapabilities } from "@app/test-config/capabilities";

import {
  controllerObject,
  hubReply,
  serveHub,
  writesOf,
} from "./__fixtures__/hub-server";
import {
  createModel,
  getModelById,
  getModels,
  setDefaultModel,
  updateModel,
} from "./models";

const HUB = "/hub/agentic";
const DEFAULT_SETTING = "/hub/settings/agentic.gateway.default";

const anthropic = controllerObject("Gateway", "anthropic");
const openai = controllerObject("Gateway", "openai");

const provider: ProviderResource = {
  metadata: { name: "anthropic" },
  spec: {
    displayName: "Anthropic",
    type: "anthropic",
    endpoint: "https://api.anthropic.com",
  },
};

const routes = {
  [`GET ${HUB}/gateways`]: [anthropic, openai],
  [`GET ${HUB}/gateways/anthropic`]: anthropic,
  [`GET ${HUB}/providers`]: [provider],
  [`GET ${HUB}/providers/anthropic`]: provider,
  [`GET ${DEFAULT_SETTING}`]: "openai",
};

describe("Models on the Hub", () => {
  it("lists Gateways with Provider names and the organization default", async () => {
    serveHub(routes);
    const models = await getModels();
    expect(
      models.map(({ id, provider, model, isOrganizationDefault }) => ({
        id,
        provider,
        model,
        isOrganizationDefault,
      }))
    ).toEqual([
      {
        id: "anthropic",
        provider: { id: "anthropic", name: "Anthropic" },
        model: anthropic.spec.model.name,
        isOrganizationDefault: false,
      },
      {
        id: "openai",
        provider: { id: "openai", name: "openai" },
        model: openai.spec.model.name,
        isOrganizationDefault: true,
      },
    ]);
  });

  it("reads neither Providers nor the default while they are off", async () => {
    withCapabilities({ providers: false, defaultModel: false });
    const requests = serveHub(routes);
    const model = await getModelById("anthropic");
    expect(model.provider).toEqual({ id: "anthropic", name: "anthropic" });
    expect(requests.map(({ path }) => path)).toEqual([
      `${HUB}/gateways/anthropic`,
    ]);
  });

  it.each([
    ["empty", hubReply(200, "")],
    ["missing", hubReply(404)],
  ])("has no default while the setting is %s", async (_state, reply) => {
    serveHub({ ...routes, [`GET ${DEFAULT_SETTING}`]: reply });
    const models = await getModels();
    expect(
      models.some(({ isOrganizationDefault }) => isOrganizationDefault)
    ).toBe(false);
  });

  it("creates a Gateway with the defaults, its Provider's endpoint and a Hub credential", async () => {
    const requests = serveHub(routes);
    await createModel({
      name: "Claude Sonnet",
      description: "Default for migrations",
      provider: { id: "anthropic" },
      model: "claude-sonnet-4-5",
      credential: { id: 4 },
    });
    expect(requests.at(-1)).toMatchObject({
      method: "POST",
      path: `${HUB}/gateways`,
      body: {
        metadata: {
          name: "claude-sonnet",
          annotations: { "konveyor.io/display-name": "Claude Sonnet" },
        },
        spec: {
          displayName: "Claude Sonnet",
          description: "Default for migrations",
          provider: "anthropic",
          endpoint: "https://api.anthropic.com",
          identity: { id: 4 },
          model: { name: "claude-sonnet-4-5", contextWindow: 200000 },
        },
      },
    });
    expect(requests.at(-1)?.body).not.toHaveProperty("spec.credentialRef");
  });

  it("refuses a create without Hub-stored credentials, before any write", async () => {
    withCapabilities({ modelCredentials: false });
    const requests = serveHub(routes);
    await expect(
      createModel({
        name: "Claude",
        provider: { id: "anthropic" },
        model: "claude-sonnet-4-5",
        endpoint: "https://api.anthropic.com",
      })
    ).rejects.toThrow("credential");
    expect(writesOf(requests)).toEqual([]);
  });

  it("updates over the current spec, keeping the Secret and context window", async () => {
    withCapabilities({ entityDescriptions: false, modelCredentials: false });
    const requests = serveHub(routes);
    await updateModel({
      id: "anthropic",
      name: "anthropic",
      provider: { id: "anthropic" },
      model: "claude-opus-4",
      endpoint: "",
    });
    expect(requests.at(-1)).toEqual({
      method: "PUT",
      path: `${HUB}/gateways/anthropic`,
      query: "",
      body: {
        metadata: { name: "anthropic" },
        spec: {
          ...anthropic.spec,
          model: { ...anthropic.spec.model, name: "claude-opus-4" },
        },
      },
    });
  });

  it("refuses a rename it cannot store, before any write", async () => {
    withCapabilities({ entityDescriptions: false });
    const requests = serveHub(routes);
    await expect(
      updateModel({
        id: "anthropic",
        name: "Claude",
        provider: { id: "anthropic" },
        model: "claude-opus-4",
      })
    ).rejects.toThrow(RenameNotSupportedError);
    expect(writesOf(requests)).toEqual([]);
  });

  it("sets the organization default to the Gateway name, and reads nothing back", async () => {
    const requests = serveHub(routes);
    await expect(setDefaultModel("anthropic")).resolves.toBeUndefined();
    expect(requests).toEqual([
      expect.objectContaining({
        method: "PUT",
        path: DEFAULT_SETTING,
        body: "anthropic",
      }),
    ]);
  });

  it("names the request field the Hub refuses", async () => {
    serveHub({
      ...routes,
      [`PUT ${HUB}/gateways/anthropic`]: hubReply(400, {
        error: 'json: unknown field "identity"',
      }),
    });
    await expect(
      updateModel({
        id: "anthropic",
        name: "anthropic",
        provider: { id: "anthropic" },
        model: "claude-opus-4",
        credential: { id: 4 },
      })
    ).rejects.toMatchObject({ agenticReason: "BadRequest" });
  });
});
