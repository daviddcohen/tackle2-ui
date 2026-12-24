import type * as Crd from "@app/api/agentic/contract";
import {
  SKILL_COLLECTION_ENUMERATING_REASON,
  SKILL_COLLECTION_LABEL,
  SKILL_RESOLVABLE_CONDITION,
} from "@app/api/agentic/contract";
import type {
  ProposedSkillCollection,
  ProposedSkillCollectionSpec,
  SkillAttachment,
} from "@app/api/agentic/proposed";
import {
  SkillSourceKind,
  ownedFrontmatterBody,
  skillSourceKind,
} from "@app/utils/skills";

import type { ProposedCapabilities } from "../capabilities";
import {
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
  currentCondition,
  isOperatorManaged,
  toDescribedSpec,
  toDisplayName,
  toEntityId,
  toEntityRef,
  toReadiness,
  toResourceName,
  toUpdateTime,
} from "./common";

/**
 * A card stays Ready when its image cannot be found; only its Resolvable
 * condition says so. Unknown there means that the registry could not be
 * checked, which is no problem of the card.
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

export const toLoadPolicy = (
  type: Crd.SkillCardType | undefined
): SkillLoadPolicy => type || "skill";

/** A lone "/" means the root, which has no `subPath`. */
const toSubPath = (path: string | undefined) => {
  const trimmed = path?.trim().replace(/^\/+|\/+$/g, "");
  return trimmed ? trimmed : undefined;
};

/** Undefined when neither list was read: unknown, not none. */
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
    .map((agent): SkillAssociation => ({
      scope: "agent",
      resource: {
        id: toEntityId(agent.metadata),
        name: toDisplayName(agent.metadata, agent.spec),
      },
    }));
  const hubLinks = (attachments ?? [])
    .filter(({ skill }) => skill === id)
    .map(({ scope, resource }): SkillAssociation => ({
      scope,
      resource: { id: resource.id, name: resource.name ?? `#${resource.id}` },
    }));
  return [...agentLinks, ...hubLinks];
};

/** An empty source field still names the kind. */
const presentSourceKind = (spec: Crd.SkillCardSpec) =>
  spec.image != null
    ? "image"
    : spec.source != null
      ? "source"
      : spec.inline != null
        ? "inline"
        : undefined;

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
    operatorManaged: isOperatorManaged(card),
    // An empty label value names no collection.
    ...(generatedBy != null && generatedBy !== "" ? { generatedBy } : {}),
    createTime: card.metadata.creationTimestamp,
    updateTime: toUpdateTime(card.metadata),
  };
};

/**
 * Leaves out a frontmatter that only repeats the name and description: the save
 * writes it again from the fields, so that a new description reaches the
 * agents.
 */
export const editableContent = (skill: Skill | null): string => {
  if (skill?.content == null) return "";
  return (
    ownedFrontmatterBody(skill.content, {
      name: toResourceName(skill.id),
      description: skill.description.trim() || skill.name,
    }) ?? skill.content
  );
};

/** A card has exactly one source. */
const NO_SOURCE: Crd.SkillCardSpec = {
  inline: undefined,
  source: undefined,
  ref: undefined,
  subPath: undefined,
  image: undefined,
};

/**
 * The Hub replaces the whole spec, so `base` keeps what the request does not
 * set. An absent `type` means `skill` and stays absent while the policy is
 * unchanged.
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
  const controllerOwned = controllerOwnedSkills(collection);
  return {
    id: toEntityId(collection.metadata),
    name: toDisplayName(collection.metadata, spec),
    description: spec.description ?? "",
    skills: members.map((ref) => toEntityRef(ref, skillNames)),
    ...(sourceEntries.length > 0 ? { sourceEntries } : {}),
    ...(controllerOwned.length > 0 ? { controllerOwned } : {}),
    ...(spec.image != null
      ? { image: spec.image, loadPolicy: toLoadPolicy(spec.type) }
      : {}),
    ...toCollectionReadiness(collection),
    operatorManaged: isOperatorManaged(collection),
  };
};

/**
 * Ready False with reason `Enumerating` is the controller reading the skills of
 * its image, not a fault.
 */
const toCollectionReadiness = (
  collection: Crd.SkillCollection
): Pick<SkillCollection, "readiness" | "isEnumerating"> => {
  const ready = currentCondition(collection);
  return ready?.status === "False" &&
    ready.reason === SKILL_COLLECTION_ENUMERATING_REASON
    ? { isEnumerating: true }
    : { readiness: toReadiness(collection) };
};

/**
 * The cards the controller makes from the collection's image. No entry names
 * them, and a save must not add one.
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

const unusedEntryName = (name: string, taken: Set<string>) => {
  let candidate = name;
  for (let suffix = 2; taken.has(candidate); suffix++) {
    candidate = `${name}-${suffix}`;
  }
  taken.add(candidate);
  return candidate;
};

/**
 * Entries that name an image or a repository are always kept, and a kept entry
 * keeps its name, which may differ from its card's. The Hub replaces the whole
 * spec, so `base` keeps the rest.
 */
export const toSkillCollectionSpec = (
  request: SkillCollectionRequest,
  base: ProposedSkillCollectionSpec = {},
  controllerOwned: readonly string[] = [],
  proposed: Partial<ProposedCapabilities> = {}
): ProposedSkillCollectionSpec => {
  const described = { ...base, ...toDescribedSpec(request, proposed) };
  if (request.image != null) {
    return { ...described, image: request.image, type: request.loadPolicy };
  }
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
  return { ...described, skills: [...kept, ...added] };
};
