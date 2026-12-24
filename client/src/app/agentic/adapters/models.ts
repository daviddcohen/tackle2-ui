import type * as Crd from "@app/api/agentic/contract";
import {
  PROVIDER_LABEL,
  type ProposedGateway,
  type ProposedGatewaySpec,
  type ProviderResource,
} from "@app/api/agentic/proposed";
import { readyCondition } from "@app/utils/skills";

import type { ProposedCapabilities } from "../capabilities";
import {
  ModelProjection,
  ModelRequest,
  Provider,
  ProviderRequest,
  VerificationStatus,
} from "../types";

import {
  NameIndex,
  currentCondition,
  toDescribedSpec,
  toDisplayName,
  toEntityId,
  toEntityRef,
} from "./common";

type GatewaySpec = ProposedGatewaySpec;

/**
 * The CRD requires a context window. This one is used when the provider does
 * not list the model's own.
 */
export const DEFAULT_CONTEXT_WINDOW = 200000;

const VERIFYING_REASON = "Verifying";

/** Providers with no `/v1/models` to check (AWS Bedrock, Google Vertex AI). */
const VERIFICATION_SKIPPED_REASON = "VerificationSkipped";

/**
 * `notVerified` is usable: the controller checked neither the endpoint nor the
 * credential.
 */
export const toVerificationStatus = (
  resource: Pick<Crd.Gateway, "metadata" | "status">
): VerificationStatus => {
  const ready = currentCondition(resource);
  if (ready == null || ready.reason === VERIFYING_REASON) return "pending";
  if (ready.status !== "True") return "unreachable";
  return ready.reason === VERIFICATION_SKIPPED_REASON
    ? "notVerified"
    : "verified";
};

/**
 * The ids the controller knows. It treats any other as an OpenAI-compatible
 * endpoint, so a Model that names one keeps it on edit.
 */
export const PROVIDER_CATALOG = [
  "anthropic",
  "openai",
  "xai",
  "gcp_vertex_ai",
  "aws_bedrock",
] as const;

type CatalogProviderId = (typeof PROVIDER_CATALOG)[number];

/**
 * The controller knows these as `openai`; a Provider says which service it is.
 */
export const OPENAI_COMPATIBLE_PROVIDER_TYPES = [
  "azure_openai",
  "ollama",
  "other",
] as const;

/** In the order the Provider form lists them. */
export const PROVIDER_TYPES = [
  "aws_bedrock",
  "anthropic",
  "azure_openai",
  "gcp_vertex_ai",
  "ollama",
  "openai",
  "xai",
  "other",
] as const;

type ProviderTypeId = (typeof PROVIDER_TYPES)[number];

/** As the controller matches ids: `AWS-Bedrock` is `aws_bedrock`. */
const normalizeProviderId = (id: string) => id.toLowerCase().replace(/-/g, "_");

export const toProviderTypeId = (type: string): ProviderTypeId | undefined => {
  const normalized = normalizeProviderId(type);
  return PROVIDER_TYPES.find((typeId) => typeId === normalized);
};

export const toRuntimeProviderId = (type: string): string => {
  const typeId = toProviderTypeId(type);
  if (typeId == null) return type;
  return (OPENAI_COMPATIBLE_PROVIDER_TYPES as readonly string[]).includes(
    typeId
  )
    ? "openai"
    : typeId;
};

export const toCatalogProviderId = (
  providerId: string
): CatalogProviderId | undefined => {
  const normalized = normalizeProviderId(providerId);
  return PROVIDER_CATALOG.find((catalogId) => catalogId === normalized);
};

export interface ModelJoins {
  providerNames?: NameIndex;
  catalogLabels?: NameIndex;
  defaultGateway?: string;
}

export const toModel = (
  gateway: Crd.Gateway | ProposedGateway,
  joins: ModelJoins = {}
): ModelProjection => {
  const spec: GatewaySpec = gateway.spec;
  const ready = readyCondition(gateway.status?.conditions);
  const verificationStatus = toVerificationStatus(gateway);
  const id = toEntityId(gateway.metadata);
  // The label counts only where Provider resources are read: elsewhere the Hub
  // fills nothing from it.
  const providerName =
    joins.providerNames != null
      ? gateway.metadata.labels?.[PROVIDER_LABEL]
      : undefined;
  return {
    id,
    name: toDisplayName(gateway.metadata, spec),
    description: spec.description,
    ...(providerName != null
      ? { provider: toEntityRef(providerName, joins.providerNames) }
      : {
          provider: {
            id: spec.provider,
            name:
              joins.catalogLabels?.get(
                toCatalogProviderId(spec.provider) ?? spec.provider
              ) ?? spec.provider,
          },
          isRuntimeProvider: true,
        }),
    model: spec.model.name,
    contextWindow: spec.model.contextWindow,
    endpoint: spec.endpoint,
    verificationStatus,
    statusReason: ready?.message,
    isOrganizationDefault: joins.defaultGateway === id,
  };
};

export const toGatewayLabels = (
  request: Pick<ModelRequest, "provider">
): Record<string, string> | undefined =>
  request.provider != null
    ? { [PROVIDER_LABEL]: request.provider.id }
    : undefined;

/**
 * A changed model id does not keep the context window, which was the previous
 * model's, unless the request names no Provider: then the administrator set it.
 */
export const toGatewaySpec = (
  { provider, model, contextWindow, ...request }: ModelRequest,
  base: GatewaySpec,
  proposed: Partial<ProposedCapabilities> = {}
): GatewaySpec => ({
  ...base,
  ...toDescribedSpec(request, proposed),
  ...(provider != null
    ? {
        provider: toRuntimeProviderId(provider.providerType),
        endpoint: provider.endpoint.trim() || base.endpoint,
      }
    : {}),
  model: {
    ...base.model,
    name: model,
    contextWindow:
      contextWindow ??
      (provider != null && base.model.name !== model
        ? DEFAULT_CONTEXT_WINDOW
        : base.model.contextWindow),
  },
});

/** No `credentialRef`: a Hub with `providers` sets it from the Provider. */
export const toNewGatewaySpec = (
  {
    provider,
    model,
    contextWindow = DEFAULT_CONTEXT_WINDOW,
    ...request
  }: ModelRequest & Required<Pick<ModelRequest, "provider">>,
  proposed: Partial<ProposedCapabilities> = {}
): Omit<GatewaySpec, "credentialRef"> => ({
  ...toDescribedSpec(request, proposed),
  provider: toRuntimeProviderId(provider.providerType),
  endpoint: provider.endpoint.trim(),
  model: { name: model, contextWindow },
});

export const toProvider = (provider: ProviderResource): Provider => {
  const ready = readyCondition(provider.status?.conditions);
  const verificationStatus = toVerificationStatus(provider);
  const { spec } = provider;
  return {
    id: toEntityId(provider.metadata),
    name: toDisplayName(provider.metadata, spec),
    description: spec.description,
    providerType: spec.type,
    endpoint: spec.endpoint,
    credential:
      spec.identity != null
        ? {
            id: spec.identity.id,
            name: spec.identity.name ?? `#${spec.identity.id}`,
          }
        : undefined,
    verificationStatus,
    statusReason: ready?.message,
  };
};

/** No `credentialRef`: a Hub with `providers` makes it from `identity`. */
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
