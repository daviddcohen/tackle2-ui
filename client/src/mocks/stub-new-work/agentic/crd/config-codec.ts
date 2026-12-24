/**
 * The configuration plane of the mock as Hub resources: one store per kind
 * (`hubResourceHandlers` serves it with the Hub's semantics) over the
 * catalog, which keeps its domain model, validation and cascades. A read
 * encodes the catalog entity with the inverse adapters (`inverse.ts`); a
 * write decodes the resource into the request the catalog takes and checks
 * it there.
 *
 * - The resource name is the entity id, so the seeded ids are the resource
 *   names and mock URLs keep them; a create takes its id from
 *   `metadata.name`.
 * - A PUT replaces the spec, as on the Hub: the name comes from the
 *   proposed `spec.displayName`, else is the one from create. A renamed
 *   Agent, Gateway, SkillCollection or workflow keeps its create-time
 *   display-name annotation and is served with the new name in
 *   `spec.displayName`. Skill associations are not on a SkillCard (they
 *   are Agents' `skillCards` and the attachments route), so a SkillCard
 *   PUT keeps them.
 * - What the CRD refuses is refused before the catalog sees it
 *   (`crd-schema.ts`); the catalog takes any name and reference. What it
 *   refuses of a Provider, or of the label that names one (proposed: 400,
 *   404, 409), becomes the Hub's answer: 400 and 404 keep their status, a
 *   conflict is a 500 as Kubernetes errors are.
 * - In `partialConfiguration`, every Model's Ready condition is False with
 *   reason Verifying.
 */
import type { HttpHandler } from "msw/http";

import type { EntityId, ModelProjection } from "@app/agentic";
import { DISPLAY_NAME_ANNOTATION, toDisplayName } from "@app/agentic/adapters";
import type { SkillCard } from "@app/api/agentic/contract";
import {
  PROVIDER_LABEL,
  type ProposedAgentResource,
  type ProposedGateway,
  type ProposedSkillCollection,
  type ProviderResource,
} from "@app/api/agentic/proposed";
import { HUB_AGENTIC_PATHS } from "@app/api/rest/agentic/paths";

import * as catalog from "../catalog";
import { MockHttpError, db } from "../db";
import { getMockWorld } from "../mock-world";

import {
  agentCauses,
  gatewayCauses,
  skillCardCauses,
  skillCollectionCauses,
} from "./crd-schema";
import {
  type CrdObject,
  type HubResourceKind,
  type HubResourceOptions,
  type HubResourceStore,
  hubResourceHandlers,
} from "./hub-resource";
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
} from "./inverse";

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

/** The name after a PUT: the proposed display name, else `otherwise`. */
export const keptName = (spec: object, otherwise: string) => {
  const proposed =
    "displayName" in spec && typeof spec.displayName === "string"
      ? spec.displayName.trim()
      : "";
  return proposed || otherwise;
};

const nameOf = (resource: CrdObject): EntityId => resource.metadata.name ?? "";

/**
 * The display names the annotated kinds' resources were created with,
 * by kind and resource name, for the current mock database. The Hub keeps
 * the create-time `konveyor.io/display-name` annotation on every update (a
 * PUT copies only `spec`), so a rename lives in `spec.displayName` alone.
 */
const createNamesByDb = new WeakMap<object, Map<string, string>>();
const createNames = () => {
  let names = createNamesByDb.get(db);
  if (names == null) {
    names = new Map();
    createNamesByDb.set(db, names);
  }
  return names;
};

/**
 * A resource as the Hub serves it after a rename: the annotation from create,
 * the current name in `spec.displayName`. Unchanged when never renamed.
 */
const withCreateName = <Resource extends CrdObject>(
  kind: string,
  resource: Resource
): Resource => {
  const createName = createNames().get(`${kind}/${nameOf(resource)}`);
  const name = resource.metadata.annotations?.[DISPLAY_NAME_ANNOTATION];
  if (createName == null || name == null || createName === name) {
    return resource;
  }
  return {
    ...resource,
    metadata: {
      ...resource.metadata,
      annotations: {
        ...resource.metadata.annotations,
        [DISPLAY_NAME_ANNOTATION]: createName,
      },
    },
    spec: { ...(resource.spec as object), displayName: name },
  };
};

/** A store over catalog functions in domain terms. */
interface CatalogKind<Entity, Resource extends CrdObject> {
  list: () => Entity[];
  get: (id: EntityId) => Entity;
  encode: (entity: Entity) => Resource;
  create: (resource: Resource) => Entity;
  /** `createName`: what it is called once its spec names it no more. */
  update: (
    id: EntityId,
    resource: Resource,
    current: Entity,
    createName: string
  ) => void;
  remove: (id: EntityId) => void;
  /**
   * Set for a kind named by the create-time annotation: a rename keeps the
   * annotation and serves the new name in `spec.displayName`.
   */
  annotatedKind?: string;
}

export const catalogStore = <
  Entity extends { name: string },
  Resource extends CrdObject,
>(
  kind: CatalogKind<Entity, Resource>
): HubResourceStore<Resource> => {
  const { annotatedKind } = kind;
  const encode = (entity: Entity) =>
    annotatedKind != null
      ? withCreateName(annotatedKind, kind.encode(entity))
      : kind.encode(entity);
  return {
    list: () => kind.list().map(encode),
    get: (name) => {
      const entity = found(() => kind.get(name));
      return entity != null ? encode(entity) : undefined;
    },
    create: (resource) => encode(kind.create(resource)),
    replaceSpec: (name, spec, labels) => {
      const current = kind.get(name);
      const key = `${annotatedKind}/${name}`;
      if (annotatedKind != null && !createNames().has(key)) {
        createNames().set(key, current.name);
      }
      kind.update(
        name,
        { metadata: { name, labels }, spec } as Resource,
        current,
        createNames().get(key) ?? name
      );
    },
    remove: (name) => {
      kind.remove(name);
      createNames().delete(`${annotatedKind}/${name}`);
    },
  };
};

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
  specCauses: ({ spec }) => skillCardCauses({ ...spec }),
  seededKind: "skills",
};

export const SKILL_COLLECTION_KIND: HubResourceKind = {
  kind: "SkillCollection",
  plural: "skillcollections",
  specFields: ["version", "image", "type", "skills"],
  proposedSpecFields: ["displayName", "description"],
  specCauses: ({ spec }) => skillCollectionCauses({ ...spec }),
  seededKind: "skillCollections",
};

/** While Providers are served, the Hub fills a labelled Gateway from its own. */
const isFilledFromProvider = (
  { metadata }: CrdObject,
  { proposed }: HubResourceOptions
) => proposed && metadata.labels?.[PROVIDER_LABEL] != null;

export const GATEWAY_KIND: HubResourceKind = {
  kind: "Gateway",
  plural: "gateways",
  specFields: ["provider", "endpoint", "credentialRef", "model"],
  proposedSpecFields: ["displayName", "description"],
  proposedUpdateLabels: [PROVIDER_LABEL],
  filledSpecFields: (gateway, options) =>
    isFilledFromProvider(gateway, options)
      ? ["provider", "endpoint", "credentialRef"]
      : [],
  specCauses: (gateway, options) =>
    gatewayCauses({ ...gateway.spec }, isFilledFromProvider(gateway, options)),
  seededKind: "models",
};

const PROVIDER_FIELDS = [
  "displayName",
  "description",
  "type",
  "endpoint",
  "identity",
];

export const PROVIDER_KIND: HubResourceKind = {
  kind: "Provider",
  plural: "providers",
  specFields: [],
  proposedSpecFields: PROVIDER_FIELDS,
  // Proposed: served as the catalog holds it (the credential by name).
  filledSpecFields: () => PROVIDER_FIELDS,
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
  specCauses: ({ spec }) => agentCauses({ ...spec }),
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
      },
      nameOf(card)
    ),
  update: (id, card) =>
    catalog.updateSkill(id, {
      ...toSkillRequestOf(card),
      name: card.spec.displayName || id,
      loadPolicy: card.spec.type ?? "skill",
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
  annotatedKind: "skillcollections",
  create: (collection) =>
    catalog.createSkillCollection(
      toSkillCollectionRequestOf(collection, createdName(collection)),
      nameOf(collection)
    ),
  update: (id, collection, _current, createName) =>
    catalog.updateSkillCollection(
      id,
      toSkillCollectionRequestOf(
        collection,
        keptName(collection.spec, createName)
      )
    ),
  remove: catalog.deleteSkillCollection,
});

/** The connection a Gateway on no Provider states itself. */
const runtimeProviderOf = ({ spec }: ProposedGateway) => ({
  provider: spec.provider,
  endpoint: spec.endpoint,
});

const isOnProvider = ({ metadata }: ProposedGateway) =>
  metadata.labels?.[PROVIDER_LABEL] != null;

export const gatewayStore = catalogStore<ModelProjection, ProposedGateway>({
  list: () => catalog.listModels().map(withScenarioVerification),
  get: (id) => withScenarioVerification(catalog.getModel(id)),
  encode: (model) => fromModel(model, catalog.providerTypeOf(model)),
  annotatedKind: "gateways",
  create: (gateway) =>
    catalog.createModel(
      toModelRequestOf(gateway, createdName(gateway)),
      nameOf(gateway),
      isOnProvider(gateway) ? undefined : runtimeProviderOf(gateway)
    ),
  update: (id, gateway, current, createName) =>
    catalog.updateModel(
      id,
      toModelRequestOf(gateway, keptName(gateway.spec, createName)),
      // A PUT keeps the label the Gateway has, so it stays on its Provider.
      isOnProvider(gateway) || !current.isRuntimeProvider
        ? undefined
        : runtimeProviderOf(gateway)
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
  annotatedKind: "agents",
  create: (agent) =>
    catalog.createAgent(
      toAgentRequestOf(agent, createdName(agent)),
      nameOf(agent)
    ),
  update: (id, agent, _current, createName) =>
    catalog.updateAgent(
      id,
      toAgentRequestOf(agent, keptName(agent.spec, createName))
    ),
  remove: catalog.deleteAgent,
});

// --------------------------------------------------------------- handlers

const H = HUB_AGENTIC_PATHS;

/**
 * The Hub's own configuration routes (`agentic` group): Skills,
 * Skill collections, Gateways and Agents. `proposed` accepts the proposed
 * spec fields (`agentic-proposed` is on too).
 */
export const configResourceHandlers = (
  options: HubResourceOptions
): HttpHandler[] => [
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
