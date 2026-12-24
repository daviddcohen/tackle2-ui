import {
  EntityId,
  IdRef,
  SkillCollectionRequest,
  SkillCollectionUpdate,
  WithId,
  assertNotRenamed,
} from "../../../agentic";
import {
  isOperatorManaged,
  toCreateMetadata,
  toDisplayName,
  toSkill,
  toSkillCollection,
  toSkillCollectionSpec,
} from "../../../agentic/adapters";
import { capabilities } from "../../../agentic/capabilities";
import type * as Crd from "../../agentic/contract";
import * as hub from "../agent-runs";

import { named } from "./execution-common";
import { joinedList, readSkillCards, readSkillCollections } from "./lists";
import {
  OwnerWritesError,
  RefusedError,
  SkillOwner,
  changedCollectionSpec,
  failureOf,
  writeAgent,
  writeOwners,
} from "./skill-attachments";

const cardNames = (cards: Crd.SkillCard[] | undefined) =>
  named(cards, (card) => toSkill(card).name);

export const getSkillCollections = async () => {
  const [collections, cards] = await Promise.all([
    readSkillCollections(),
    joinedList(readSkillCards),
  ]);
  const names = cardNames(cards);
  return collections.map((collection) => toSkillCollection(collection, names));
};

export const getSkillCollectionById = async (collectionId: EntityId) => {
  const [collection, cards] = await Promise.all([
    hub.getSkillCollection(collectionId),
    joinedList(readSkillCards),
  ]);
  return toSkillCollection(collection, cardNames(cards));
};

/** An agent that is not on the Hub any more is named by its id. */
const agentOwner = (id: EntityId, agent?: Crd.AgentResource): SkillOwner => ({
  type: "agent",
  id,
  name: agent != null ? toDisplayName(agent.metadata, agent.spec) : id,
});

/**
 * `agents` are the ones the caller adds next: checked here, a refused agent
 * leaves no collection behind.
 */
export const createSkillCollection = async ({
  agents,
  ...request
}: SkillCollectionRequest & { agents?: IdRef[] }) => {
  const metadata = toCreateMetadata(request.name);
  if (agents != null && agents.length > 0) {
    const all = await hub.getAgents();
    const failed = agents.flatMap(({ id }) => {
      const agent = all.find(({ metadata }) => metadata.name === id);
      if (agent != null && !isOperatorManaged(agent)) return [];
      const refusal = agent == null ? "notFound" : "operatorManaged";
      return [failureOf(agentOwner(id, agent), new RefusedError(refusal))];
    });
    if (failed.length > 0) throw new OwnerWritesError({ done: [], failed });
  }
  return toSkillCollection(
    await hub.createSkillCollection(
      metadata,
      toSkillCollectionSpec(request, {}, [], capabilities)
    )
  );
};

export const updateSkillCollection = async ({
  id: collectionId,
  ...request
}: WithId<SkillCollectionUpdate>) => {
  const current = await hub.getSkillCollection(collectionId);
  if (!capabilities.entityDescriptions) {
    assertNotRenamed(toSkillCollection(current), request.name);
  }
  await hub.updateSkillCollection(
    collectionId,
    changedCollectionSpec(current, request, capabilities)
  );
};

export const deleteSkillCollection = (collectionId: EntityId) =>
  hub.deleteSkillCollection(collectionId);

/** Rejects with `OwnerWritesError` when some agents were not written. */
export const updateSkillCollectionAgents = async ({
  collectionId,
  add = [],
  remove = [],
}: {
  collectionId: EntityId;
  add?: IdRef[];
  remove?: IdRef[];
}) => {
  const adding = new Set(add.map(({ id }) => id));
  const removing = new Set(remove.map(({ id }) => id));
  if (adding.size === 0 && removing.size === 0) return;
  // The collection must exist: an unknown one is a 404 before any write.
  const [, all] = await Promise.all([
    hub.getSkillCollection(collectionId),
    hub.getAgents(),
  ]);
  const result = await writeOwners(
    [...adding, ...removing].map((id) => {
      const agent = all.find(({ metadata }) => metadata.name === id);
      return {
        owners: [agentOwner(id, agent)],
        write: async () => {
          if (agent == null) throw new RefusedError("notFound");
          await writeAgent(
            id,
            "skillCollections",
            collectionId,
            adding.has(id)
          );
        },
      };
    })
  );
  if (result.failed.length > 0) throw new OwnerWritesError(result);
};
