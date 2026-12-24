import axios from "axios";

import {
  EntityId,
  ModelProjection,
  ModelRequest,
  WithId,
  assertNotRenamed,
} from "../../../agentic";
import {
  ModelJoins,
  PROVIDER_CATALOG,
  toCreateMetadata,
  toGatewayLabels,
  toGatewaySpec,
  toModel,
  toNewGatewaySpec,
  toProvider,
} from "../../../agentic/adapters";
import { capabilities } from "../../../agentic/capabilities";
import * as hub from "../agent-runs";

import type { Translate } from "./application-migrations";
import { asSaved } from "./as-saved";
import {
  joinedList,
  readDefaultGateway,
  readGateways,
  readProviders,
} from "./lists";
import { PROPOSED_AGENTIC_PATHS as P } from "./paths";

const modelJoins = async (t: Translate): Promise<ModelJoins> => {
  const [providers, defaultGateway] = await Promise.all([
    capabilities.providers
      ? joinedList(readProviders)
      : Promise.resolve(undefined),
    capabilities.defaultModel
      ? joinedList(readDefaultGateway)
      : Promise.resolve(undefined),
  ]);
  return {
    // A Gateway's Provider label counts only when this is set.
    providerNames: capabilities.providers
      ? new Map(
          (providers ?? []).map((provider) => {
            const { id, name } = toProvider(provider);
            return [id, name];
          })
        )
      : undefined,
    // `openai` is any OpenAI-compatible service, not only OpenAI's.
    catalogLabels: new Map(
      PROVIDER_CATALOG.map((id) => [
        id,
        id === "openai"
          ? t("agentic.provider.openaiCompatible")
          : t(`agentic.provider.types.${id}`),
      ])
    ),
    defaultGateway,
  };
};

export const getModels = async (t: Translate): Promise<ModelProjection[]> => {
  const [gateways, joins] = await Promise.all([readGateways(), modelJoins(t)]);
  return gateways.map((gateway) => toModel(gateway, joins));
};

export const createModel = async ({
  provider,
  ...request
}: ModelRequest): Promise<ModelProjection> => {
  if (!capabilities.providers || provider == null) {
    throw new Error(
      "Creating a model needs a model provider, which this Hub does not support."
    );
  }
  return toModel(
    await hub.createGateway(
      {
        ...toCreateMetadata(request.name),
        labels: toGatewayLabels({ provider }),
      },
      toNewGatewaySpec({ ...request, provider }, capabilities)
    )
  );
};

export const updateModel = async ({
  id: modelId,
  ...request
}: WithId<ModelRequest>): Promise<ModelProjection> => {
  const current = await hub.getGateway(modelId);
  if (!capabilities.entityDescriptions) {
    assertNotRenamed(toModel(current), request.name);
  }
  const spec = toGatewaySpec(request, current.spec, capabilities);
  const labels = capabilities.providers ? toGatewayLabels(request) : undefined;
  await hub.updateGateway(modelId, spec, labels);
  const saved = asSaved(current, spec);
  return toModel(
    {
      ...saved,
      metadata: {
        ...saved.metadata,
        labels: { ...saved.metadata.labels, ...labels },
      },
    },
    { providerNames: capabilities.providers ? new Map() : undefined }
  );
};

export const setDefaultModel = async (modelId: EntityId): Promise<void> => {
  await axios.put<void>(P.defaultGateway, JSON.stringify(modelId), {
    headers: { "Content-Type": "application/json" },
  });
};

export const deleteModel = (modelId: EntityId) => hub.deleteGateway(modelId);
