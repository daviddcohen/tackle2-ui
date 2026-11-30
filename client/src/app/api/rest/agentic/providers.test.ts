import type { ProviderResource } from "@app/api/agentic/proposed";

import { hubReply, serveHub } from "./__fixtures__/hub-server";
import {
  createProvider,
  deleteProvider,
  getAvailableModels,
  getProviders,
  updateProvider,
} from "./providers";

const HUB = "/hub/agentic";

const anthropic: ProviderResource = {
  metadata: { name: "anthropic", creationTimestamp: "2026-11-01T09:00:00Z" },
  spec: {
    displayName: "Anthropic",
    description: "Direct API",
    type: "anthropic",
    endpoint: "https://api.anthropic.com",
    identity: { id: 4, name: "anthropic-key" },
  },
  status: {
    conditions: [
      {
        type: "Ready",
        status: "True",
        reason: "Verified",
        lastTransitionTime: "2026-11-01T09:01:00Z",
      },
    ],
  },
};

describe("Providers (proposed)", () => {
  it("lists Providers with their display name, type and credential", async () => {
    serveHub({ [`GET ${HUB}/providers`]: [anthropic] });
    expect(await getProviders()).toEqual([
      expect.objectContaining({
        id: "anthropic",
        name: "Anthropic",
        description: "Direct API",
        providerType: "anthropic",
        endpoint: "https://api.anthropic.com",
        credential: { id: 4, name: "anthropic-key" },
        verificationStatus: "verified",
      }),
    ]);
  });

  it("creates, replaces and deletes a Provider by resource name", async () => {
    const requests = serveHub({});
    const created = await createProvider({
      name: "Local Ollama",
      providerType: "ollama",
      endpoint: "http://ollama:11434",
    });
    expect(created.id).toBe("local-ollama");
    await updateProvider({
      id: "local-ollama",
      name: "Ollama",
      providerType: "ollama",
      endpoint: "http://ollama:11434",
      credential: { id: 9 },
    });
    await deleteProvider("local-ollama");
    expect(
      requests.map(({ method, path, body }) => [method, path, body])
    ).toEqual([
      [
        "POST",
        `${HUB}/providers`,
        {
          metadata: { name: "local-ollama" },
          spec: {
            displayName: "Local Ollama",
            type: "ollama",
            endpoint: "http://ollama:11434",
          },
        },
      ],
      [
        "PUT",
        `${HUB}/providers/local-ollama`,
        {
          metadata: { name: "local-ollama" },
          spec: {
            displayName: "Ollama",
            type: "ollama",
            endpoint: "http://ollama:11434",
            identity: { id: 9 },
          },
        },
      ],
      ["DELETE", `${HUB}/providers/local-ollama`, undefined],
    ]);
  });

  it("lists the models a Provider offers", async () => {
    serveHub({
      [`GET ${HUB}/providers/anthropic/models`]: [
        { id: "claude-sonnet-4-5", displayName: "Claude Sonnet 4.5" },
      ],
    });
    expect(await getAvailableModels("anthropic")).toEqual([
      { id: "claude-sonnet-4-5", displayName: "Claude Sonnet 4.5" },
    ]);
  });

  it("classifies a Hub without Providers as not found", async () => {
    serveHub({ [`GET ${HUB}/providers`]: hubReply(404) });
    await expect(getProviders()).rejects.toMatchObject({
      agenticReason: "NotFound",
    });
  });
});
