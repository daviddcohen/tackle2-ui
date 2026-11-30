/**
 * The configuration plane of the mock as Hub resources: one store per kind
 * (`hubResourceHandlers` serves it with the Hub's semantics) over the
 * catalog, which keeps its domain model, validation and cascades. A read
 * encodes the catalog entity with the inverse adapters
 * (`@app/agentic/adapters/inverse`); a write decodes the resource into the
 * request the catalog takes and checks it there.
 *
 * - The resource name is the entity id, so the seeded ids are the resource
 *   names and mock URLs keep them; a create takes its id from
 *   `metadata.name`.
 * - A PUT replaces the spec, as on the Hub: the name comes from the
 *   proposed `spec.displayName`, else stays. Skill associations are not on
 *   a SkillCard (they are Agents' `skillCards` and the attachments route),
 *   so a SkillCard PUT keeps them.
 * - A catalog refusal (400, 404, 409) becomes the Hub's answer: 400 and 404
 *   keep their status, a conflict is a 500 as Kubernetes errors are.
 * - In `partialConfiguration`, every Model's Ready condition is False with
 *   reason Verifying.
 */
import type { RestHandler } from "msw";

import type { EntityId, ModelProjection } from "@app/agentic";
import { toDisplayName } from "@app/agentic/adapters";
import {
  fromAgent,
  fromModel,
  fromProvider,
  fromSkill,
  fromSkillCollection,
  toAgentRequestOf,
  toModelRequestOf,
  toProviderRequestOf,
  toSkillCollectionRequestOf,
  toSkillRequestOf,
} from "@app/agentic/adapters/inverse";
import type { SkillCard } from "@app/api/agentic/contract";
import type {
  ProposedAgentResource,
  ProposedGateway,
  ProposedSkillCollection,
  ProviderResource,
} from "@app/api/agentic/proposed";
import { HUB_AGENTIC_PATHS } from "@app/api/rest/agentic/paths";

import * as catalog from "../catalog";
import { MockHttpError } from "../db";
import { getMockWorld } from "../mock-world";

import {
  type CrdObject,
  type HubResourceKind,
  type HubResourceOptions,
  type HubResourceStore,
  hubResourceHandlers,
} from "./hub-resource";

/** In `partialConfiguration`, every Model is still waiting for verification. */
export const withScenarioVerification = (
  model: ModelProjection
): ModelProjection =>
  getMockWorld().scenario === "partialConfiguration"
    ? {
        ...model,
        verificationStatus: "pending",
        statusReason: "Connection verification is required.",
      }
    : model;

/** The entity, or undefined when the catalog answers 404. */
export const found = <T>(read: () => T): T | undefined => {
  try {
    return read();
  } catch (error) {
    if (error instanceof MockHttpError && error.status === 404) {
      return undefined;
    }
    throw error;
  }
};

/** The name a created resource shows: its proposed or annotated display name. */
const createdName = ({ metadata, spec }: CrdObject) =>
  toDisplayName(metadata, spec);

/** The name a PUT keeps: the proposed display name, else the current one. */
const keptName = (spec: object, current: string) => {
  const proposed =
    "displayName" in spec && typeof spec.displayName === "string"
      ? spec.displayName.trim()
      : "";
  return proposed || current;
};

const nameOf = (resource: CrdObject): EntityId => resource.metadata.name ?? "";

/** A store over catalog functions in domain terms. */
interface CatalogKind<Entity, Resource extends CrdObject> {
  list: () => Entity[];
  get: (id: EntityId) => Entity;
  encode: (entity: Entity) => Resource;
  create: (resource: Resource) => Entity;
  update: (id: EntityId, resource: Resource, current: Entity) => void;
  remove: (id: EntityId) => void;
}

const catalogStore = <Entity, Resource extends CrdObject>(
  kind: CatalogKind<Entity, Resource>
): HubResourceStore<Resource> => ({
  list: () => kind.list().map(kind.encode),
  get: (name) => {
    const entity = found(() => kind.get(name));
    return entity != null ? kind.encode(entity) : undefined;
  },
  create: (resource) => kind.encode(kind.create(resource)),
  replaceSpec: (name, spec) =>
    kind.update(name, { metadata: { name }, spec } as Resource, kind.get(name)),
  remove: (name) => kind.remove(name),
});

// ------------------------------------------------------------------ kinds

export const SKILL_CARD_KIND: HubResourceKind = {
  kind: "SkillCard",
  plural: "skillcards",
  specFields: [
    "displayName",
    "description",
    "image",
    "subPath",
    "source",
    "ref",
    "inline",
    "tags",
    "type",
    "version",
  ],
  keptSpecFields: ["tags", "version"],
  seededKind: "skills",
};

export const SKILL_COLLECTION_KIND: HubResourceKind = {
  kind: "SkillCollection",
  plural: "skillcollections",
  specFields: ["version", "image", "type", "skills"],
  proposedSpecFields: ["displayName", "description"],
  keptSpecFields: ["version", "type"],
  seededKind: "skillCollections",
};

export const GATEWAY_KIND: HubResourceKind = {
  kind: "Gateway",
  plural: "gateways",
  specFields: ["provider", "endpoint", "credentialRef", "model"],
  proposedSpecFields: ["displayName", "description", "identity"],
  seededKind: "models",
};

export const PROVIDER_KIND: HubResourceKind = {
  kind: "Provider",
  plural: "providers",
  specFields: [],
  proposedSpecFields: [
    "displayName",
    "description",
    "type",
    "endpoint",
    "identity",
  ],
  seededKind: "providers",
};

export const AGENT_KIND: HubResourceKind = {
  kind: "Agent",
  plural: "agents",
  specFields: [
    "image",
    "prompt",
    "params",
    "gitConfig",
    "execution",
    "gateways",
    "skillCards",
    "skillCollections",
  ],
  proposedSpecFields: ["displayName", "description", "capabilities"],
  keptSpecFields: ["image", "gitConfig", "execution"],
  managedFilter: true,
  createLabels: { "konveyor.io/managed": "true" },
  seededKind: "agents",
};

// ----------------------------------------------------------------- stores

/**
 * SkillCards. `spec.type` absent is a `skill` card (the CRD default), so a
 * PUT without it resets the load policy, as replacing the spec does.
 */
export const skillCardStore = catalogStore<
  ReturnType<typeof catalog.getSkill>,
  SkillCard
>({
  list: catalog.listSkills,
  get: catalog.getSkill,
  encode: fromSkill,
  create: (card) =>
    catalog.createSkill(
      {
        ...toSkillRequestOf(card),
        name: card.spec.displayName || nameOf(card),
        loadPolicy: card.spec.type ?? "skill",
        associations: [],
      },
      nameOf(card)
    ),
  update: (id, card, current) =>
    catalog.updateSkill(id, {
      ...toSkillRequestOf(card),
      name: card.spec.displayName || current.name,
      loadPolicy: card.spec.type ?? "skill",
      associations: current.associations,
    }),
  remove: catalog.deleteSkill,
});

export const skillCollectionStore = catalogStore<
  ReturnType<typeof catalog.getSkillCollection>,
  ProposedSkillCollection
>({
  list: catalog.listSkillCollections,
  get: catalog.getSkillCollection,
  encode: fromSkillCollection,
  create: (collection) =>
    catalog.createSkillCollection(
      toSkillCollectionRequestOf(collection, createdName(collection)),
      nameOf(collection)
    ),
  update: (id, collection, current) =>
    catalog.updateSkillCollection(
      id,
      toSkillCollectionRequestOf(
        collection,
        keptName(collection.spec, current.name)
      )
    ),
  remove: catalog.deleteSkillCollection,
});

export const gatewayStore = catalogStore<ModelProjection, ProposedGateway>({
  list: () => catalog.listModels().map(withScenarioVerification),
  get: (id) => withScenarioVerification(catalog.getModel(id)),
  encode: fromModel,
  create: (gateway) =>
    catalog.createModel(
      toModelRequestOf(gateway, createdName(gateway)),
      nameOf(gateway)
    ),
  update: (id, gateway, current) =>
    catalog.updateModel(
      id,
      toModelRequestOf(gateway, keptName(gateway.spec, current.name))
    ),
  remove: catalog.deleteModel,
});

export const providerStore = catalogStore<
  ReturnType<typeof catalog.getProvider>,
  ProviderResource
>({
  list: catalog.listProviders,
  get: catalog.getProvider,
  encode: fromProvider,
  create: (provider) =>
    catalog.createProvider(
      {
        ...toProviderRequestOf(provider),
        name: createdName(provider),
      },
      nameOf(provider)
    ),
  update: (id, provider, current) =>
    catalog.updateProvider(id, {
      ...toProviderRequestOf(provider),
      name: keptName(provider.spec, current.name),
    }),
  remove: catalog.deleteProvider,
});

export const agentStore = catalogStore<
  ReturnType<typeof catalog.getAgent>,
  ProposedAgentResource
>({
  list: catalog.listAgents,
  get: catalog.getAgent,
  encode: (agent) => fromAgent(agent),
  create: (agent) =>
    catalog.createAgent(
      toAgentRequestOf(agent, createdName(agent)),
      nameOf(agent)
    ),
  update: (id, agent, current) =>
    catalog.updateAgent(
      id,
      toAgentRequestOf(agent, keptName(agent.spec, current.name))
    ),
  remove: catalog.deleteAgent,
});

// --------------------------------------------------------------- handlers

const H = HUB_AGENTIC_PATHS;

/**
 * The configuration routes the Hub serves today (`agentic` group): Skills,
 * Skill collections, Gateways and Agents. `proposed` accepts the proposed
 * spec fields (`agentic-proposed` is on too).
 */
export const configResourceHandlers = (
  options: HubResourceOptions
): RestHandler[] => [
  ...hubResourceHandlers(H.skills, SKILL_CARD_KIND, skillCardStore, options),
  ...hubResourceHandlers(
    H.skillCollections,
    SKILL_COLLECTION_KIND,
    skillCollectionStore,
    options
  ),
  ...hubResourceHandlers(H.gateways, GATEWAY_KIND, gatewayStore, options),
  ...hubResourceHandlers(H.agents, AGENT_KIND, agentStore, options),
];
