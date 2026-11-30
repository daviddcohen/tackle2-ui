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
  toCreateMetadata,
  toGatewaySpec,
  toModel,
  toNewGatewaySpec,
  toProvider,
} from "../../../agentic/adapters";
import { capabilities } from "../../../agentic/capabilities";
import type { ProviderResource } from "../../agentic/proposed";
import * as hub from "../agent-runs";

import { FieldPaths, hubCall } from "./errors";
import {
  joinedList,
  readDefaultGateway,
  readGateways,
  readProviders,
} from "./lists";
import { PROPOSED_AGENTIC_PATHS as P, pathOf } from "./paths";
import { proposedFields } from "./proposed-fields";

// ---------------------------------------------------------------------------
// Models: Gateways at `/hub/agentic/gateways`. `model` is
// `spec.model.name`; verification is the Ready condition. The display name
// is the create-time annotation. Proposed: `displayName` and `description`
// (`entityDescriptions`), the credential as a Hub identity
// (`modelCredentials`), `spec.provider` naming a Provider (`providers`) and
// the organization default (`defaultModel`, a Hub setting).
// ---------------------------------------------------------------------------

const MODEL_FIELDS: FieldPaths = {
  "spec.displayName": "name",
  "spec.description": "description",
  "spec.provider": "provider",
  "spec.endpoint": "endpoint",
  "spec.model.name": "model",
  "spec.identity": "credential",
};

/** What a Model read joins: Provider names and the default, when served. */
const modelJoins = async (): Promise<ModelJoins> => {
  const [providers, defaultGateway] = await Promise.all([
    capabilities.providers
      ? joinedList(readProviders)
      : Promise.resolve(undefined),
    capabilities.defaultModel
      ? joinedList(readDefaultGateway)
      : Promise.resolve(undefined),
  ]);
  return {
    providerNames:
      providers != null
        ? new Map(
            providers.map((provider) => {
              const { id, name } = toProvider(provider);
              return [id, name];
            })
          )
        : undefined,
    defaultGateway,
  };
};

export const getModels = async (): Promise<ModelProjection[]> => {
  const [gateways, joins] = await Promise.all([
    hubCall(readGateways),
    modelJoins(),
  ]);
  return gateways.map((gateway) => toModel(gateway, joins));
};

export const getModelById = async (
  modelId: EntityId
): Promise<ModelProjection> => {
  const [gateway, joins] = await Promise.all([
    hubCall(() => hub.getGateway(modelId)),
    modelJoins(),
  ]);
  return toModel(gateway, joins);
};

/**
 * A request without its own endpoint uses its Provider's (`providers`):
 * the CRD requires an endpoint on every Gateway.
 */
const withEndpoint = async (request: ModelRequest): Promise<ModelRequest> => {
  if (request.endpoint?.trim() || !capabilities.providers) return request;
  const provider = await hubCall(() =>
    axios
      .get<ProviderResource>(pathOf(P.provider, { name: request.provider.id }))
      .then(({ data }) => data)
  );
  return { ...request, endpoint: provider.spec.endpoint };
};

/**
 * Creates a Gateway with the new-model defaults (`toNewGatewaySpec`). Its
 * credential must be a Hub identity the Hub turns into the Secret, so a
 * create needs `modelCredentials`; without it the UI offers no Create.
 */
export const createModel = async (
  request: ModelRequest
): Promise<ModelProjection> => {
  if (!capabilities.modelCredentials) {
    throw new Error(
      "Creating a model needs its credential stored on the Hub, which this Hub does not support."
    );
  }
  const complete = await withEndpoint(request);
  return toModel(
    await hubCall(
      () =>
        hub.createGateway(
          toCreateMetadata(complete.name),
          toNewGatewaySpec(complete, proposedFields())
        ),
      MODEL_FIELDS
    )
  );
};

/**
 * Replaces the Gateway's spec over its current one (the credential Secret
 * and the context window are kept). Without `entityDescriptions` the name
 * cannot change (`RenameNotSupportedError`, before any write).
 */
export const updateModel = async ({
  id: modelId,
  ...request
}: WithId<ModelRequest>) => {
  const proposed = proposedFields();
  const current = await hubCall(() => hub.getGateway(modelId));
  if (!proposed.descriptions) {
    assertNotRenamed(toModel(current), request.name);
  }
  const complete = await withEndpoint(request);
  await hubCall(
    () =>
      hub.updateGateway(
        modelId,
        toGatewaySpec(complete, current.spec, proposed)
      ),
    MODEL_FIELDS
  );
};

/**
 * Makes the Gateway the organization default (`defaultModel`): the Hub
 * setting holds its name. The Hub answers 204; the Models refetch shows
 * the new default.
 */
export const setDefaultModel = async (modelId: EntityId): Promise<void> => {
  await hubCall(() =>
    axios.put<void>(P.defaultGateway, JSON.stringify(modelId), {
      headers: { "Content-Type": "application/json" },
    })
  );
};

export const deleteModel = (modelId: EntityId) =>
  hubCall(() => hub.deleteGateway(modelId));
