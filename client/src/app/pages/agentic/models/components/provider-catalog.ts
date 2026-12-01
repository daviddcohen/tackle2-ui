import { TFunction } from "i18next";

import { EntityRef } from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";

/**
 * The providers a Model can name while the Hub has no Provider resource
 * (`capabilities.providers` off): the runtime provider ids the agentic
 * controller and its harness recognize, written as `Gateway.spec.provider`
 * (the provider constants in controller
 * `internal/controller/gateway_controller.go`, kept in step with the
 * harness `providerEnv`).
 * The controller verifies any other id as an OpenAI-compatible endpoint, so
 * a Model that names one keeps it on edit.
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
 * A provider id as the controller matches it: lowercase, with "-" read as
 * "_" (`normalizeProvider` in `gateway_controller.go`), so `aws-bedrock` and
 * `AWS_Bedrock` both name `aws_bedrock`.
 */
const normalizeProviderId = (id: string) => id.toLowerCase().replace(/-/g, "_");

/** The catalog id a runtime provider id names, if it names one. */
export const toCatalogProviderId = (
  providerId: string
): CatalogProviderId | undefined => {
  const normalized = normalizeProviderId(providerId);
  return PROVIDER_CATALOG.find((catalogId) => catalogId === normalized);
};

/** A catalog provider's label; any other runtime id as it is. */
export const catalogProviderLabel = (t: TFunction, providerId: string) => {
  const catalogId = toCatalogProviderId(providerId);
  return catalogId != null
    ? t(`agentic.model.providerCatalog.${catalogId}`)
    : providerId;
};

/**
 * A Model's provider as the UI names it: the Provider's name, or without
 * Provider resources the catalog label of its runtime id.
 */
export const modelProviderLabel = (t: TFunction, provider: EntityRef) =>
  capabilities.providers ? provider.name : catalogProviderLabel(t, provider.id);
