/**
 * Model (domain) <-> Gateway (konveyor.io/v1alpha1, `/hub/agentic/gateways`).
 */
import type * as Crd from "@app/api/agentic/contract";
import type {
  ProposedGateway,
  ProposedGatewaySpec,
  ProviderResource,
} from "@app/api/agentic/proposed";
import { readyCondition } from "@app/utils/skills";

import {
  ModelProjection,
  ModelRequest,
  Provider,
  ProviderRequest,
  ProviderType,
  VerificationStatus,
} from "../types";

import {
  NameIndex,
  ProposedFields,
  toDescribedSpec,
  toDisplayName,
  toEntityId,
  toEntityRef,
} from "./common";

type GatewaySpec = ProposedGatewaySpec;

/**
 * The context window a new Gateway declares (the CRD requires one and the
 * Model form does not ask). 200k tokens, the window of the Claude models
 * the agents run on; the controller uses it only to size compaction.
 */
export const DEFAULT_CONTEXT_WINDOW = 200000;

/** Ready reason the controller sets while its verification Job runs. */
const VERIFYING_REASON = "Verifying";

/**
 * Ready=True reason for a provider with no OpenAI-compatible `/v1/models`
 * to probe (AWS Bedrock, Google Vertex AI): usable, nothing checked.
 */
const VERIFICATION_SKIPPED_REASON = "VerificationSkipped";

/**
 * Connection state from the Gateway status:
 * - no Ready condition yet, Ready=False/Verifying, or a Ready condition older
 *   than the current spec (`observedGeneration` < `metadata.generation`,
 *   right after an update): `pending`;
 * - Ready=True: `verified`, or `notVerified` for reason
 *   `VerificationSkipped` (providers with no probe-able `/v1/models`), where
 *   the Gateway is usable but `connectionVerified` is false and the
 *   controller checked neither the endpoint nor the credential;
 *   `statusReason` carries its message;
 * - Ready=False for any other reason (`ConnectionFailed`,
 *   `AuthenticationFailed`, `EndpointUnreachable`, credential Secret errors):
 *   `unreachable`.
 */
export const toVerificationStatus = (resource: {
  metadata: Crd.ObjectMeta;
  status?: { conditions?: Crd.Condition[] };
}): VerificationStatus => {
  const ready = readyCondition(resource.status?.conditions);
  if (ready == null || ready.status === "Unknown") return "pending";
  const { generation } = resource.metadata;
  if (
    generation != null &&
    ready.observedGeneration != null &&
    ready.observedGeneration < generation
  ) {
    return "pending";
  }
  if (ready.status === "True") {
    return ready.reason === VERIFICATION_SKIPPED_REASON
      ? "notVerified"
      : "verified";
  }
  return ready.reason === VERIFYING_REASON ? "pending" : "unreachable";
};

/** What a Model read joins: provider names and the organization default. */
export interface ModelJoins {
  /** Provider display names by resource name (`providers`). */
  providerNames?: NameIndex;
  /** The name of the organization default Gateway (`defaultModel`). */
  defaultGateway?: string;
}

/**
 * Gateway -> Model. `name` is the proposed `spec.displayName`, else the
 * display-name annotation, else the resource name; `description` the
 * proposed `spec.description`; `credential` the proposed `spec.identity`
 * (a Hub identity; today the CRD references a Secret only). `provider` is
 * `spec.provider`: a Provider resource named in `providerNames` when
 * `providers` is on, else the runtime provider id as both id and name.
 * `isOrganizationDefault` is whether `defaultGateway` names it.
 */
export const toModel = (
  gateway: Crd.Gateway | ProposedGateway,
  joins: ModelJoins = {}
): ModelProjection => {
  const spec: GatewaySpec = gateway.spec;
  const ready = readyCondition(gateway.status?.conditions);
  const verificationStatus = toVerificationStatus(gateway);
  const id = toEntityId(gateway.metadata);
  return {
    id,
    name: toDisplayName(gateway.metadata, spec),
    description: spec.description,
    provider: toEntityRef(spec.provider, joins.providerNames),
    model: spec.model.name,
    endpoint: spec.endpoint,
    credential:
      spec.identity != null
        ? {
            id: spec.identity.id,
            name: spec.identity.name ?? `#${spec.identity.id}`,
          }
        : undefined,
    verificationStatus,
    lastVerified:
      verificationStatus === "pending" ? undefined : ready?.lastTransitionTime,
    statusReason: ready?.message,
    isOrganizationDefault: joins.defaultGateway === id,
  };
};

/**
 * What a Gateway spec needs that a `ModelRequest` cannot supply: the
 * credential Secret and the model's context window (both required by the CRD).
 * On update pass the current `gateway.spec`: the Hub replaces the whole spec,
 * so every field of `base` the request does not set (including fields this
 * contract does not know yet) is written back unchanged.
 */
export type GatewaySpecBase = Pick<GatewaySpec, "credentialRef"> &
  Partial<Omit<GatewaySpec, "credentialRef" | "model">> & {
    model: Omit<Crd.GatewayModel, "name"> & { name?: string };
  };

/**
 * ModelRequest -> Gateway spec, spread over `base`. `request.provider.id` is
 * written as `spec.provider` and `request.model` as `model.name`. The
 * proposed `displayName` and `description` are written when
 * `proposed.descriptions` is on, and `identity` (the request's credential)
 * when `proposed.credentials` is on; otherwise neither is sent and an edit
 * keeps the existing `credentialRef`. Without `proposed.descriptions`,
 * `name` (the create-time annotation, immutable: see `assertNotRenamed`) is
 * not written. Throws when neither the request nor `base` has an endpoint
 * (the CRD requires one).
 */
export const toGatewaySpec = (
  request: ModelRequest,
  base: GatewaySpecBase,
  proposed: ProposedFields = {}
): GatewaySpec => {
  const endpoint = request.endpoint?.trim() || base.endpoint;
  if (endpoint == null || endpoint === "") {
    throw new Error("A Gateway requires an endpoint.");
  }
  return {
    ...base,
    ...toDescribedSpec(request, proposed),
    ...(proposed.credentials
      ? {
          identity:
            request.credential != null
              ? { id: request.credential.id }
              : undefined,
        }
      : {}),
    provider: request.provider.id,
    endpoint,
    model: { ...base.model, name: request.model },
  };
};

/**
 * The spec of a new Gateway: `toGatewaySpec` over the new-model defaults
 * (`DEFAULT_CONTEXT_WINDOW`), with no `credentialRef`: on create the
 * credential is the proposed `identity`, from which the Hub makes the
 * Secret (`modelCredentials`; without it the UI does not offer Create).
 */
export const toNewGatewaySpec = (
  request: ModelRequest,
  proposed: ProposedFields = {}
): Omit<GatewaySpec, "credentialRef"> => {
  const { credentialRef: _none, ...spec } = toGatewaySpec(
    request,
    {
      credentialRef: { secretName: "" },
      model: { contextWindow: DEFAULT_CONTEXT_WINDOW },
    },
    proposed
  );
  return spec;
};

// ---------------------------------------------------------------- Providers

const PROVIDER_TYPES: readonly ProviderType[] = [
  "anthropic",
  "azure_openai",
  "vertex",
  "ollama",
  "openai",
  "other",
];

/**
 * ProviderResource (proposed, `providers`) -> Provider. `name` is
 * `spec.displayName`, else the resource name; an unknown `spec.type` reads
 * as `other`.
 */
export const toProvider = (provider: ProviderResource): Provider => {
  const ready = readyCondition(provider.status?.conditions);
  const verificationStatus = toVerificationStatus(provider);
  const { spec } = provider;
  return {
    id: toEntityId(provider.metadata),
    name: toDisplayName(provider.metadata, spec),
    description: spec.description,
    providerType: PROVIDER_TYPES.includes(spec.type) ? spec.type : "other",
    endpoint: spec.endpoint,
    credential:
      spec.identity != null
        ? {
            id: spec.identity.id,
            name: spec.identity.name ?? `#${spec.identity.id}`,
          }
        : undefined,
    verificationStatus,
    lastVerified:
      verificationStatus === "pending" ? undefined : ready?.lastTransitionTime,
    statusReason: ready?.message,
  };
};

/** ProviderRequest -> ProviderResource spec (the whole spec: no hidden fields). */
export const toProviderSpec = (
  request: ProviderRequest
): ProviderResource["spec"] => ({
  displayName: request.name.trim(),
  description: request.description?.trim() || undefined,
  type: request.providerType,
  endpoint: request.endpoint.trim(),
  identity:
    request.credential != null ? { id: request.credential.id } : undefined,
});
