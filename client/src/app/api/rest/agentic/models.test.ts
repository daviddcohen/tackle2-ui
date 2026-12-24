import type { ProviderResource } from "@app/api/agentic/proposed";
import { withoutCapabilities } from "@app/test-config/capabilities";

import { controllerObject, serveHub } from "./__fixtures__/hub-server";
import { createModel, getModels, setDefaultModel, updateModel } from "./models";

const HUB = "/hub/agentic";
const t = (key: string) => key;
const DEFAULT_SETTING = "/hub/settings/agentic.gateway.default";

const sample = controllerObject("Gateway", "anthropic");
// A Gateway that uses the Provider resource "anthropic-production".
const anthropic = {
  ...sample,
  metadata: {
    ...sample.metadata,
    labels: {
      ...sample.metadata.labels,
      "konveyor.io/provider": "anthropic-production",
    },
  },
};
// A Gateway made outside the UI: no Provider resource.
const openai = controllerObject("Gateway", "openai");

const provider: ProviderResource = {
  metadata: { name: "anthropic-production" },
  spec: {
    displayName: "Anthropic Production",
    type: "anthropic",
    endpoint: "https://api.anthropic.com",
  },
};

const routes = {
  [`GET ${HUB}/gateways`]: [anthropic, openai],
  [`GET ${HUB}/gateways/anthropic`]: anthropic,
  [`GET ${HUB}/gateways/openai`]: openai,
  [`GET ${HUB}/providers`]: [provider],
  [`GET ${DEFAULT_SETTING}`]: "openai",
};

/** The request's Provider, as the Model form passes it. */
const azure = {
  id: "azure-corp",
  providerType: "azure_openai",
  endpoint: "https://azure.example.com/openai",
};

describe("Models on the Hub", () => {
  it("lists Gateways with their Provider resources and the organization default", async () => {
    serveHub(routes);
    expect(await getModels(t)).toMatchObject([
      {
        id: "anthropic",
        provider: { id: "anthropic-production", name: "Anthropic Production" },
        model: anthropic.spec.model.name,
        isOrganizationDefault: false,
      },
      {
        // No label: the runtime provider, named by its catalog label.
        id: "openai",
        provider: { id: "openai", name: "agentic.provider.openaiCompatible" },
        isRuntimeProvider: true,
        model: openai.spec.model.name,
        isOrganizationDefault: true,
      },
    ]);
  });

  it("names the runtime provider on a Hub without Provider resources", async () => {
    withoutCapabilities();
    const requests = serveHub(routes);
    const models = await getModels(t);
    expect(models.map(({ provider }) => provider)).toEqual([
      { id: "anthropic", name: "agentic.provider.types.anthropic" },
      { id: "openai", name: "agentic.provider.openaiCompatible" },
    ]);
    expect(requests.map(({ path }) => path)).toEqual([`${HUB}/gateways`]);
  });

  it("creates a Gateway that uses its Provider", async () => {
    const requests = serveHub(routes);
    await createModel({
      name: "GPT 4o",
      description: "Default for migrations",
      provider: azure,
      model: "gpt-4o",
      contextWindow: 128000,
    });
    expect(requests.at(-1)).toMatchObject({
      method: "POST",
      path: `${HUB}/gateways`,
      body: {
        metadata: {
          name: "gpt-4o",
          annotations: { "konveyor.io/display-name": "GPT 4o" },
          labels: { "konveyor.io/provider": "azure-corp" },
        },
        spec: {
          displayName: "GPT 4o",
          description: "Default for migrations",
          provider: "openai",
          endpoint: "https://azure.example.com/openai",
          model: { name: "gpt-4o", contextWindow: 128000 },
        },
      },
    });
    // A Hub with `providers` sets the credential from the Provider.
    expect(requests.at(-1)?.body).not.toHaveProperty("spec.credentialRef");
  });

  // Without `providers` nothing lists a model's window, so the saved one stays.
  it("keeps the Secret and context window of a saved Model", async () => {
    withoutCapabilities();
    const requests = serveHub(routes);
    await updateModel({
      id: "openai",
      name: "openai",
      description: "Not stored",
      model: "gpt-4.1",
    });
    expect(requests.at(-1)?.body).toEqual({
      metadata: { name: "openai" },
      spec: {
        ...openai.spec,
        model: { ...openai.spec.model, name: "gpt-4.1" },
      },
    });
  });

  it("moves a Model to another Provider, without the old model's context window", async () => {
    const { model } = anthropic.spec;
    const requests = serveHub({
      ...routes,
      [`GET ${HUB}/gateways/anthropic`]: {
        ...anthropic,
        spec: {
          ...anthropic.spec,
          model: { ...model, contextWindow: 1000000 },
        },
      },
    });
    await updateModel({
      id: "anthropic",
      name: "anthropic",
      provider: azure,
      model: "gpt-4o",
    });
    expect(requests.at(-1)).toEqual({
      method: "PUT",
      path: `${HUB}/gateways/anthropic`,
      query: "",
      body: {
        metadata: {
          name: "anthropic",
          labels: { "konveyor.io/provider": "azure-corp" },
        },
        spec: {
          ...anthropic.spec,
          displayName: "anthropic",
          provider: "openai",
          endpoint: "https://azure.example.com/openai",
          model: { ...model, name: "gpt-4o", contextWindow: 200000 },
        },
      },
    });
  });

  it("sets the organization default to the Gateway name", async () => {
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
});
