import axios, { AxiosError } from "axios";

import { EntityId, SkillCollectionUpdate } from "../../../agentic";
import {
  controllerOwnedSkills,
  isOperatorManaged,
  toSkillCollection,
  toSkillCollectionSpec,
} from "../../../agentic/adapters";
import {
  ProposedCapabilities,
  capabilities,
} from "../../../agentic/capabilities";
import { agenticErrorReason } from "../../../agentic/errors";
import { getAxiosErrorMessage } from "../../../utils/utils";
import type * as Crd from "../../agentic/contract";
import type {
  SkillAttachmentRef,
  SkillAttachmentsPatch,
} from "../../agentic/proposed";
import * as hub from "../agent-runs";

import { notServed } from "./errors";
import { settleAtMost } from "./execution-common";
import { PROPOSED_AGENTIC_PATHS as P, pathOf } from "./paths";

export type SkillOwner =
  | { type: "agent"; id: EntityId; name: string }
  | { type: "skillCollection"; id: EntityId; name: string }
  | { type: "archetype"; id: number; name: string }
  | { type: "targetProfile"; id: number; name: string }
  | { type: "application"; id: number; name: string };

export type SkillOwnerType = SkillOwner["type"];

export const skillOwnerKey = (owner: Pick<SkillOwner, "type" | "id">) =>
  `${owner.type}:${owner.id}`;

/** Why a write was refused before it was sent. */
export type SkillAttachmentRefusal =
  /** An operator-managed Agent or collection: the operator reverts edits. */
  | "operatorManaged"
  /** A collection that enumerates an image: the controller owns its members. */
  | "fromImage"
  /** A collection member its image or Git source provides, not a card entry. */
  | "fromSource"
  /** The collection's only entry: the CRD needs at least one. */
  | "lastSkill"
  /** An Agent the change names that is not on the Hub. */
  | "notFound";

/** A write the UI refused before sending it. */
export class RefusedError extends Error {
  constructor(readonly refusal: SkillAttachmentRefusal) {
    super(refusal);
    this.name = "RefusedError";
  }
}

const CR_WRITES_IN_FLIGHT = 6;

export interface SkillAttachmentsChange {
  skillId: EntityId;
  attach?: SkillOwner[];
  detach?: SkillOwner[];
}

export interface SkillAttachmentFailure {
  owner: SkillOwner;
  /** Set when the UI refused the write; else the Hub's message. */
  refusal?: SkillAttachmentRefusal;
  message: string;
}

export interface SkillAttachmentsResult {
  done: SkillOwner[];
  failed: SkillAttachmentFailure[];
}

/** Some of the owners were not written: `result` names each. */
export class OwnerWritesError extends Error {
  constructor(readonly result: SkillAttachmentsResult) {
    super(
      result.failed
        .map(({ owner, message }) => `${owner.name}: ${message}`)
        .join("; ")
    );
    this.name = "OwnerWritesError";
  }
}

const isHubScope = (owner: SkillOwner) =>
  owner.type === "archetype" ||
  owner.type === "targetProfile" ||
  owner.type === "application";

const toRef = (owner: SkillOwner): SkillAttachmentRef => ({
  scope: owner.type as SkillAttachmentRef["scope"],
  resource: { id: owner.id as number },
});

/**
 * The Hub replaces the whole spec, so the agent is read again first: a change
 * someone made since the form opened stays.
 */
export const writeAgent = async (
  name: EntityId,
  field: "skillCards" | "skillCollections",
  id: EntityId,
  add: boolean
) => {
  const agent = await hub.getAgent(name);
  const refs = agent.spec[field] ?? [];
  if (refs.some(({ ref }) => ref === id) === add) return;
  if (isOperatorManaged(agent)) throw new RefusedError("operatorManaged");
  await hub.updateAgent(name, {
    ...agent.spec,
    [field]: add
      ? [...refs, { ref: id }]
      : refs.filter(({ ref }) => ref !== id),
  });
};

/** The spec of a collection just read, with the update's changes to its skills. */
export const changedCollectionSpec = (
  collection: Crd.SkillCollection,
  { skills: { add, remove }, ...request }: SkillCollectionUpdate,
  proposed?: Partial<ProposedCapabilities>
) => {
  const removed = new Set(remove.map(({ id }) => id));
  const kept = toSkillCollection(collection).skills.filter(
    ({ id }) => !removed.has(id)
  );
  const spec = toSkillCollectionSpec(
    { ...request, skills: [...kept, ...add] },
    collection.spec,
    controllerOwnedSkills(collection),
    proposed
  );
  if (spec.skills?.length === 0) throw new RefusedError("lastSkill");
  return spec;
};

const writeCollection = async (
  name: EntityId,
  skillId: EntityId,
  add: boolean
) => {
  const collection = await hub.getSkillCollection(name);
  if (isOperatorManaged(collection)) {
    throw new RefusedError("operatorManaged");
  }
  if (collection.spec.image != null) throw new RefusedError("fromImage");
  if (!add && controllerOwnedSkills(collection).includes(skillId)) {
    throw new RefusedError("fromSource");
  }
  const current = toSkillCollection(collection);
  if (current.skills.some(({ id }) => id === skillId) === add) return;
  const card = [{ id: skillId }];
  const spec = changedCollectionSpec(collection, {
    name: current.name,
    description: current.description,
    skills: add ? { add: card, remove: [] } : { add: [], remove: card },
  });
  await hub.updateSkillCollection(name, spec);
};

/** An owner that is gone has nothing left to detach. */
const unlessGone = async (write: Promise<void>) => {
  try {
    await write;
  } catch (error) {
    if (agenticErrorReason(error) !== "NotFound") throw error;
  }
};

/** All archetypes, target profiles and applications in one request. */
const writeHubScopes = async (
  skillId: EntityId,
  add: SkillOwner[],
  remove: SkillOwner[]
) => {
  const path = pathOf(P.skillCardAttachments, { name: skillId });
  if (!capabilities.hubScopeSkills) throw notServed(path, "NotFound");
  const body: SkillAttachmentsPatch = {
    add: add.map(toRef),
    remove: remove.map(toRef),
  };
  await axios.patch<void>(path, body);
};

export const failureOf = (
  owner: SkillOwner,
  error: unknown
): SkillAttachmentFailure =>
  error instanceof RefusedError
    ? { owner, refusal: error.refusal, message: error.message }
    : { owner, message: getAxiosErrorMessage(error as AxiosError) };

interface OwnerWrite {
  owners: SkillOwner[];
  write: () => Promise<void>;
}

/** Tries every write. The result names the owners in the order of the writes. */
export const writeOwners = async (
  writes: OwnerWrite[]
): Promise<SkillAttachmentsResult> => {
  const settled = await settleAtMost(writes, CR_WRITES_IN_FLIGHT, ({ write }) =>
    write()
  );
  const result: SkillAttachmentsResult = { done: [], failed: [] };
  settled.forEach((outcome, index) => {
    const { owners } = writes[index];
    if (outcome.status === "fulfilled") {
      result.done.push(...owners);
    } else {
      result.failed.push(
        ...owners.map((owner) => failureOf(owner, outcome.reason))
      );
    }
  });
  return result;
};

/**
 * Tries every write and never rejects: the result names what failed. The skill
 * is read before it is attached, because the Hub accepts an agent that names an
 * unknown skill, and that agent then runs nothing.
 */
export const changeSkillAttachments = async ({
  skillId,
  attach = [],
  detach = [],
}: SkillAttachmentsChange): Promise<SkillAttachmentsResult> => {
  if (attach.some((owner) => !isHubScope(owner))) {
    try {
      await hub.getSkillCard(skillId);
    } catch (error) {
      const detached = await changeSkillAttachments({ skillId, detach });
      return {
        done: detached.done,
        failed: [
          ...attach.map((owner) => failureOf(owner, error)),
          ...detached.failed,
        ],
      };
    }
  }

  const hubAdd = attach.filter(isHubScope);
  const hubRemove = detach.filter(isHubScope);
  const crWrites = [
    ...attach.map((owner) => ({ owner, add: true })),
    ...detach.map((owner) => ({ owner, add: false })),
  ].filter(({ owner }) => !isHubScope(owner));

  const writes = crWrites.map(({ owner, add }): OwnerWrite => ({
    owners: [owner],
    write: () => {
      const write =
        owner.type === "agent"
          ? writeAgent(owner.id, "skillCards", skillId, add)
          : writeCollection(owner.id as EntityId, skillId, add);
      return add ? write : unlessGone(write);
    },
  }));
  if (hubAdd.length > 0 || hubRemove.length > 0) {
    writes.push({
      owners: [...hubAdd, ...hubRemove],
      write: () => writeHubScopes(skillId, hubAdd, hubRemove),
    });
  }

  return writeOwners(writes);
};
