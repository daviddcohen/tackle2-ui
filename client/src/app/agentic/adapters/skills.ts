/**
 * Skill (domain) <-> SkillCard (konveyor.io/v1alpha1, `/hub/agentic/skills`),
 * and Skill collection <-> SkillCollection (`/hub/agentic/skillcollections`).
 */
import type * as Crd from "@app/api/agentic/contract";
import {
  MANAGED_LABEL,
  READY_CONDITION,
  SKILL_COLLECTION_ENUMERATING_REASON,
  SKILL_COLLECTION_LABEL,
  SKILL_RESOLVABLE_CONDITION,
} from "@app/api/agentic/contract";
import type {
  ProposedSkillCollection,
  ProposedSkillCollectionSpec,
  SkillAttachment,
} from "@app/api/agentic/proposed";
import { SkillSourceKind, skillSourceKind } from "@app/utils/skills";

import {
  AgentSkillUse,
  Skill,
  SkillAssociation,
  SkillCollection,
  SkillCollectionRequest,
  SkillCollectionSourceEntry,
  SkillLoadPolicy,
  SkillRequest,
  SkillSourceType,
} from "../types";

import {
  NameIndex,
  ProposedFields,
  isOperatorManaged,
  toDescribedSpec,
  toDisplayName,
  toEntityId,
  toEntityRef,
  toReadiness,
  toUpdateTime,
  withReadinessPending,
} from "./common";

/**
 * The card's Ready condition. An image card stays Ready when its image
 * cannot be found: the Resolvable condition says so (False), and the skill
 * reads not ready with its message. Resolvable Unknown (the registry could
 * not be checked) is not a problem the card has.
 */
const toSkillReadiness = (
  card: Crd.SkillCard,
  kind: SkillSourceKind | undefined
) => {
  const ready = toReadiness(card);
  const resolvable =
    kind === "image"
      ? toReadiness(card, SKILL_RESOLVABLE_CONDITION)
      : undefined;
  return ready?.ready !== false && resolvable?.ready === false
    ? resolvable
    : ready;
};

const SOURCE_TYPES = {
  inline: "inline",
  source: "git",
  image: "oci",
} as const satisfies Record<string, SkillSourceType>;

/** `spec.type` -> load policy: an absent type is `skill`, the CRD default. */
const toLoadPolicy = (type: Crd.SkillCardType | undefined): SkillLoadPolicy =>
  type ?? "skill";

/** `"/"`, `""` and surrounding slashes mean the root of the repository or image (no subPath). */
const toSubPath = (path: string | undefined) => {
  const trimmed = path?.trim().replace(/^\/+|\/+$/g, "");
  return trimmed ? trimmed : undefined;
};

/**
 * The associations of a SkillCard: the Agents whose `spec.skillCards` name
 * it (`agents`, the reverse reference) and its Hub-scope attachments
 * (`attachments`, the proposed `skillattachments` list). A source that was
 * not read adds nothing; with neither, `undefined` (unknown, not "none").
 */
const toSkillAssociations = (
  id: string,
  agents?: readonly Crd.AgentResource[],
  attachments?: readonly SkillAttachment[]
): SkillAssociation[] | undefined => {
  if (agents == null && attachments == null) return undefined;
  const agentLinks = (agents ?? [])
    .filter((agent) =>
      (agent.spec.skillCards ?? []).some(({ ref }) => ref === id)
    )
    .map(
      (agent): SkillAssociation => ({
        scope: "agent",
        resource: {
          id: toEntityId(agent.metadata),
          name: toDisplayName(agent.metadata, agent.spec),
        },
      })
    );
  const hubLinks = (attachments ?? [])
    .filter(({ skill }) => skill === id)
    .map(
      ({ scope, resource }): SkillAssociation => ({
        scope,
        resource: { id: resource.id, name: resource.name ?? `#${resource.id}` },
      })
    );
  return [...agentLinks, ...hubLinks];
};

/** The source field a spec sets, though empty: it still names the kind. */
const presentSourceKind = (spec: Crd.SkillCardSpec) =>
  spec.image != null
    ? "image"
    : spec.source != null
      ? "source"
      : spec.inline != null
        ? "inline"
        : undefined;

/**
 * SkillCard -> Skill. `name` is `spec.displayName`, else `metadata.name`.
 * `associations` come from `agents` (the reverse of `Agent.spec.skillCards`)
 * and `attachments` (Hub scopes, `hubScopeSkills`); without either they are
 * undefined. A card with no source maps to `inline` with no content.
 * `repoPath` is the `subPath` of a Git or an image card. `operatorManaged`
 * marks the operator's built-in cards, `generatedBy` the cards a collection
 * generates from its image. `loadPolicy` is `spec.type` (`rule` or `skill`;
 * absent is `skill`). `updateTime` is the last spec write
 * (`metadata.managedFields`).
 */
export const toSkill = (
  card: Crd.SkillCard,
  agents?: readonly Crd.AgentResource[],
  attachments?: readonly SkillAttachment[]
): Skill => {
  const id = toEntityId(card.metadata);
  const { spec } = card;
  const kind = skillSourceKind(spec) ?? presentSourceKind(spec);
  const readiness = toSkillReadiness(card, kind);
  const generatedBy = card.metadata.labels?.[SKILL_COLLECTION_LABEL];
  return {
    id,
    name: spec.displayName || id,
    description: spec.description ?? "",
    sourceType: kind != null ? SOURCE_TYPES[kind] : "inline",
    content: kind === "inline" ? spec.inline : undefined,
    repoUrl: kind === "source" ? spec.source : undefined,
    repoBranch: kind === "source" ? spec.ref : undefined,
    repoPath: kind === "source" || kind === "image" ? spec.subPath : undefined,
    imageRef: kind === "image" ? spec.image : undefined,
    loadPolicy: toLoadPolicy(spec.type),
    associations: toSkillAssociations(id, agents, attachments),
    ...(readiness != null ? { readiness } : {}),
    ...withReadinessPending(card),
    operatorManaged: isOperatorManaged(card),
    // An empty label value names no collection.
    ...(generatedBy != null && generatedBy !== "" ? { generatedBy } : {}),
    createTime: card.metadata.creationTimestamp,
    updateTime: toUpdateTime(card.metadata),
  };
};

/** The source fields of a SkillCard spec: exactly one source is written. */
const NO_SOURCE: Crd.SkillCardSpec = {
  inline: undefined,
  source: undefined,
  ref: undefined,
  subPath: undefined,
  image: undefined,
};

/**
 * The skills and skill collections an Agent names, for the delete checks
 * and the edit warnings of skills and collections.
 */
export const toAgentSkillUse = (
  resource: Crd.AgentResource
): AgentSkillUse => ({
  id: toEntityId(resource.metadata),
  name: toDisplayName(resource.metadata, resource.spec),
  skillIds: (resource.spec.skillCards ?? []).map(({ ref }) => ref),
  collectionIds: (resource.spec.skillCollections ?? []).map(({ ref }) => ref),
  isListed: resource.metadata.labels?.[MANAGED_LABEL] === "true",
});

/**
 * SkillRequest -> SkillCard spec, spread over `base` and setting exactly one
 * source. `repoPath` is the `subPath` of a Git or an image source. On update
 * pass the current `card.spec` as `base`: the Hub replaces the whole spec, so
 * `tags`, `version` and any field this contract does not know yet are kept
 * from it. `loadPolicy` writes `spec.type` only when it differs from the card's
 * current one (absent counts as `skill`), so an unchanged policy keeps an
 * absent `type` absent; a request without it keeps `type`. `name` is
 * `spec.displayName`, so a Skill can be renamed (its resource name cannot).
 * `associations` are not written here: the `agent` scope lives on
 * `Agent.spec.skillCards`, the Hub scopes have no backend yet.
 */
export const toSkillCardSpec = (
  request: SkillRequest,
  base: Crd.SkillCardSpec = {}
): Crd.SkillCardSpec => {
  const type =
    request.loadPolicy == null || request.loadPolicy === toLoadPolicy(base.type)
      ? base.type
      : request.loadPolicy;
  const common: Crd.SkillCardSpec = {
    ...base,
    ...NO_SOURCE,
    ...(type !== base.type ? { type } : {}),
    displayName: request.name,
    description: request.description || undefined,
  };
  switch (request.sourceType) {
    case "git":
      return {
        ...common,
        source: request.repoUrl,
        ref: request.repoBranch || undefined,
        subPath: toSubPath(request.repoPath),
      };
    case "oci":
      return {
        ...common,
        image: request.imageRef,
        subPath: toSubPath(request.repoPath),
      };
    default:
      return { ...common, inline: request.content ?? "" };
  }
};

/**
 * SkillCollection -> Skill collection. `skills` are the `skillCardRef`
 * entries plus `status.resolvedSkills` (the cards the controller generates
 * when it enumerates `spec.image`), without duplicates; `skillNames` resolves
 * display names. The `image` and `source` entries have no card: they are
 * `sourceEntries`. `image` is `spec.image`, whose members the controller
 * generates. `readiness` is the Ready condition. `name` is the proposed
 * `spec.displayName`, else the display-name annotation, else the resource
 * name; `description` is the proposed `spec.description`, else "".
 */
export const toSkillCollection = (
  collection: Crd.SkillCollection | ProposedSkillCollection,
  skillNames?: NameIndex
): SkillCollection => {
  const spec: ProposedSkillCollectionSpec = collection.spec;
  const refs = (spec.skills ?? []).flatMap(({ skillCardRef }) =>
    skillCardRef != null ? [skillCardRef] : []
  );
  const members = [
    ...new Set([...refs, ...(collection.status?.resolvedSkills ?? [])]),
  ];
  const sourceEntries = (spec.skills ?? []).flatMap(
    ({ name, skillCardRef, image, source }): SkillCollectionSourceEntry[] => {
      if (skillCardRef != null) return [];
      if (image != null) return [{ name, sourceType: "oci", location: image }];
      if (source != null) {
        return [{ name, sourceType: "git", location: source }];
      }
      return [];
    }
  );
  return {
    id: toEntityId(collection.metadata),
    name: toDisplayName(collection.metadata, spec),
    description: spec.description ?? "",
    skills: members.map((ref) => toEntityRef(ref, skillNames)),
    ...(sourceEntries.length > 0 ? { sourceEntries } : {}),
    ...(spec.image != null ? { image: spec.image } : {}),
    ...toCollectionReadiness(collection),
    ...withReadinessPending(collection),
    operatorManaged: isOperatorManaged(collection),
  };
};

/**
 * A collection's readiness. Ready False with reason `Enumerating` is the
 * controller reading the skills of its image, not a fault: it is
 * `isEnumerating`, not readiness.
 */
const toCollectionReadiness = (
  collection: Crd.SkillCollection
): Pick<SkillCollection, "readiness" | "isEnumerating"> => {
  const readiness = toReadiness(collection);
  const reason = collection.status?.conditions?.find(
    ({ type }) => type === READY_CONDITION
  )?.reason;
  return readiness?.ready === false &&
    reason === SKILL_COLLECTION_ENUMERATING_REASON
    ? { readiness: undefined, isEnumerating: true }
    : { readiness };
};

/**
 * Members the controller owns: cards in `status.resolvedSkills` that no
 * `skillCardRef` entry names (those it generates from `spec.image`).
 * `toSkillCollection` lists them, so an edit form sends them back; pass them
 * to `toSkillCollectionSpec` so they are not written as `skillCardRef`
 * duplicates.
 */
export const controllerOwnedSkills = (
  collection: Crd.SkillCollection
): string[] => {
  const refs = new Set(
    (collection.spec.skills ?? []).flatMap(({ skillCardRef }) =>
      skillCardRef != null ? [skillCardRef] : []
    )
  );
  return (collection.status?.resolvedSkills ?? []).filter(
    (name) => !refs.has(name)
  );
};

/** `name` if no entry uses it yet, else `name-2`, `name-3`, ... */
const unusedEntryName = (name: string, taken: Set<string>) => {
  let candidate = name;
  for (let suffix = 2; taken.has(candidate); suffix++) {
    candidate = `${name}-${suffix}`;
  }
  taken.add(candidate);
  return candidate;
};

/**
 * SkillCollectionRequest -> SkillCollection spec, spread over `base`, with
 * the proposed `displayName` and `description` when `proposed.descriptions`
 * is on.
 * - Entries of `base` keep their position and every field, including their
 *   `name` (the list-map key, which may differ from the card name): an
 *   `image`/`source` entry (read-only `sourceEntries` in the domain) is
 *   always kept, a `skillCardRef` entry is kept while the request still
 *   lists its card.
 * - Each requested Skill with no entry yet is appended as
 *   `{ name, skillCardRef }`, named after the card (made unique among the
 *   entry names), except `controllerOwned` members (see
 *   `controllerOwnedSkills`): the controller generates those cards, so they
 *   are never written as entries.
 *
 * Throws for a collection that enumerates `spec.image`: its members are
 * controller-owned. The CRD requires at least one entry. Without
 * `proposed.descriptions`, `name` (the create-time annotation: see
 * `assertNotRenamed`) and `description` are not written.
 */
export const toSkillCollectionSpec = (
  request: SkillCollectionRequest,
  base: ProposedSkillCollectionSpec = {},
  controllerOwned: readonly string[] = [],
  proposed: ProposedFields = {}
): ProposedSkillCollectionSpec => {
  if (base.image != null) {
    throw new Error(
      "The members of a collection that enumerates an image cannot be edited."
    );
  }
  const requested = new Set(
    request.skills
      .map(({ id }) => id)
      .filter((id) => !controllerOwned.includes(id))
  );
  const kept = (base.skills ?? []).filter(
    ({ skillCardRef }) => skillCardRef == null || requested.has(skillCardRef)
  );
  const present = new Set(kept.map(({ skillCardRef }) => skillCardRef));
  const taken = new Set(kept.map(({ name }) => name));
  const added = [...requested]
    .filter((id) => !present.has(id))
    .map((id) => ({ name: unusedEntryName(id, taken), skillCardRef: id }));
  return {
    ...base,
    ...toDescribedSpec(request, proposed),
    skills: [...kept, ...added],
  };
};
