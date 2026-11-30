import {
  EntityId,
  IdRef,
  SkillCollectionRequest,
  WithId,
  assertNotRenamed,
} from "../../../agentic";
import {
  NameIndex,
  controllerOwnedSkills,
  isOperatorManaged,
  toCreateMetadata,
  toDisplayName,
  toSkill,
  toSkillCollection,
  toSkillCollectionSpec,
} from "../../../agentic/adapters";
import type { SkillCard } from "../../agentic/contract";
import * as hub from "../agent-runs";

import { FieldPaths, assertAllExist, hubCall } from "./errors";
import { joinedList, readSkillCards, readSkillCollections } from "./lists";
import { proposedFields } from "./proposed-fields";

// ---------------------------------------------------------------------------
// Skill collections: SkillCollections at `/hub/agentic/skillcollections`.
// Members are `spec.skills[].skillCardRef` plus the cards the controller
// resolves (`status.resolvedSkills`). The display name is the create-time
// annotation; `displayName` and `description` are proposed spec fields
// (`entityDescriptions`).
// ---------------------------------------------------------------------------

const COLLECTION_FIELDS: FieldPaths = {
  "spec.displayName": "name",
  "spec.description": "description",
  "spec.skills": "skills",
};

const skillNames = (cards: SkillCard[] | undefined): NameIndex | undefined =>
  cards != null
    ? new Map(
        cards.map((card) => [card.metadata.name ?? "", toSkill(card).name])
      )
    : undefined;

export const getSkillCollections = async () => {
  const [collections, cards] = await Promise.all([
    hubCall(readSkillCollections),
    joinedList(readSkillCards),
  ]);
  const names = skillNames(cards);
  return collections.map((collection) => toSkillCollection(collection, names));
};

export const getSkillCollectionById = async (collectionId: EntityId) => {
  const [collection, cards] = await Promise.all([
    hubCall(() => hub.getSkillCollection(collectionId)),
    joinedList(readSkillCards),
  ]);
  return toSkillCollection(collection, skillNames(cards));
};

export const createSkillCollection = async (request: SkillCollectionRequest) =>
  toSkillCollection(
    await hubCall(
      () =>
        hub.createSkillCollection(
          toCreateMetadata(request.name),
          toSkillCollectionSpec(request, {}, [], proposedFields())
        ),
      COLLECTION_FIELDS
    )
  );

/**
 * Replaces the collection's spec over its current one. Without
 * `entityDescriptions` the name cannot change (`RenameNotSupportedError`,
 * before any write).
 */
export const updateSkillCollection = async ({
  id: collectionId,
  ...request
}: WithId<SkillCollectionRequest>) => {
  const proposed = proposedFields();
  const current = await hubCall(() => hub.getSkillCollection(collectionId));
  if (!proposed.descriptions) {
    assertNotRenamed(toSkillCollection(current), request.name);
  }
  await hubCall(
    () =>
      hub.updateSkillCollection(
        collectionId,
        toSkillCollectionSpec(
          request,
          current.spec,
          controllerOwnedSkills(current),
          proposed
        )
      ),
    COLLECTION_FIELDS
  );
};

export const deleteSkillCollection = (collectionId: EntityId) =>
  hubCall(() => hub.deleteSkillCollection(collectionId));

/**
 * Makes `collections` exactly the Skill collections the SkillCard is a
 * member of: one PUT per collection whose membership changes (not atomic,
 * last write wins). Every change is checked before the first write.
 * Refused: an unknown collection, operator-managed collections, a
 * collection that enumerates `spec.image` (`toSkillCollectionSpec` throws),
 * removing a member an `image`/`source` entry provides, and removing the last
 * entry (the CRD needs one).
 */
export const updateSkillCollectionMemberships = async ({
  skillId,
  collections,
}: {
  skillId: EntityId;
  collections: IdRef[];
}) => {
  const wanted = new Set(collections.map(({ id }) => id));
  // The SkillCard must exist: an unknown one is a 404 before any write.
  const [all, card] = await Promise.all([
    hubCall(hub.getSkillCollections),
    hubCall(() => hub.getSkillCard(skillId)),
  ]);
  const skillName = toSkill(card).name;
  assertAllExist(
    wanted,
    all.map(({ metadata }) => metadata.name ?? ""),
    "Skill collections"
  );
  const changes = all.flatMap((collection) => {
    const current = toSkillCollection(collection);
    const has = current.skills.some(({ id }) => id === skillId);
    if (has === wanted.has(current.id)) return [];
    if (current.operatorManaged) {
      throw new Error(
        `${current.name} is managed by Konveyor and cannot be changed here.`
      );
    }
    const owned = controllerOwnedSkills(collection);
    if (has && owned.includes(skillId)) {
      throw new Error(
        `${skillName} comes from an image or source entry of ${current.name} and cannot be removed here.`
      );
    }
    const skills = has
      ? current.skills.filter(({ id }) => id !== skillId)
      : [...current.skills, { id: skillId }];
    const spec = toSkillCollectionSpec(
      {
        name: current.name,
        description: current.description,
        skills: skills.map(({ id }) => ({ id })),
      },
      collection.spec,
      owned
    );
    if ((spec.skills ?? []).length === 0) {
      throw new Error(
        `${skillName} is the only skill in ${current.name}. A skill collection needs at least one skill.`
      );
    }
    return [{ name: current.id, spec }];
  });
  for (const { name, spec } of changes) {
    await hubCall(() => hub.updateSkillCollection(name, spec));
  }
};

/**
 * Makes `agents` exactly the Agents that use the SkillCollection: one PUT per
 * Agent whose `spec.skillCollections` changes (not atomic, last write wins).
 * Every change is checked before the first write; an unknown collection or
 * Agent and operator-managed Agents are refused.
 */
export const updateSkillCollectionAgents = async ({
  collectionId,
  agents,
}: {
  collectionId: EntityId;
  agents: IdRef[];
}) => {
  const wanted = new Set(agents.map(({ id }) => id));
  // The collection must exist: an unknown one is a 404 before any write.
  const [, all] = await Promise.all([
    hubCall(() => hub.getSkillCollection(collectionId)),
    hubCall(hub.getAgents),
  ]);
  assertAllExist(
    wanted,
    all.map(({ metadata }) => metadata.name ?? ""),
    "Agents"
  );
  const changes = all.flatMap((agent) => {
    const name = agent.metadata.name ?? "";
    const refs = agent.spec.skillCollections ?? [];
    const has = refs.some(({ ref }) => ref === collectionId);
    if (has === wanted.has(name)) return [];
    if (isOperatorManaged(agent)) {
      throw new Error(
        `${toDisplayName(agent.metadata, agent.spec)} is managed by Konveyor and cannot be changed here.`
      );
    }
    const skillCollections = has
      ? refs.filter(({ ref }) => ref !== collectionId)
      : [...refs, { ref: collectionId }];
    return [{ name, spec: { ...agent.spec, skillCollections } }];
  });
  for (const { name, spec } of changes) {
    await hubCall(() => hub.updateAgent(name, spec));
  }
};
