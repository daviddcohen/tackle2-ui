import axios from "axios";

import {
  EntityId,
  IdRef,
  SkillCollection,
  SkillCollectionRequest,
  WithId,
} from "../../../agentic";

import { AGENTIC_ENDPOINTS, id } from "./paths";

const { skills: SKILLS, skillCollections: SKILL_COLLECTIONS } =
  AGENTIC_ENDPOINTS;

// ---------------------------------------------------------------------------
// Skill collections. Real backend: exists. `/hub/agentic/skillcollections`.
// Members are `spec.skills[].skillCardRef`; `description` has no CRD field.
// ---------------------------------------------------------------------------

export const getSkillCollections = () =>
  axios.get<SkillCollection[]>(SKILL_COLLECTIONS).then(({ data }) => data);

export const getSkillCollectionById = (collectionId: EntityId) =>
  axios
    .get<SkillCollection>(`${SKILL_COLLECTIONS}/${id(collectionId)}`)
    .then(({ data }) => data);

export const createSkillCollection = (request: SkillCollectionRequest) =>
  axios
    .post<SkillCollection>(SKILL_COLLECTIONS, request)
    .then(({ data }) => data);

export const updateSkillCollection = ({
  id: collectionId,
  ...request
}: WithId<SkillCollectionRequest>) =>
  axios
    .put<void>(`${SKILL_COLLECTIONS}/${id(collectionId)}`, request)
    .then(() => undefined);

export const deleteSkillCollection = (collectionId: EntityId) =>
  axios
    .delete<void>(`${SKILL_COLLECTIONS}/${id(collectionId)}`)
    .then(() => undefined);

/**
 * Makes `collections` exactly the Skill collections the Skill is a member of
 * (edits each collection's `skills`). Real backend: partial. No endpoint;
 * one PUT `/agentic/skillcollections/:name` per changed collection
 * (`spec.skills[].skillCardRef`), not atomic, last write wins.
 */
export const updateSkillCollectionMemberships = ({
  skillId,
  collections,
}: {
  skillId: EntityId;
  collections: IdRef[];
}) =>
  axios
    .put<void>(`${SKILLS}/${id(skillId)}/collections`, { collections })
    .then(() => undefined);

/**
 * Makes `agents` exactly the Agents that use the Skill collection (edits each
 * Agent's `skillCollections`). Real backend: partial. No endpoint; one PUT
 * `/agentic/agents/:name` per changed Agent (`spec.skillCollections[].ref`),
 * not atomic, last write wins.
 */
export const updateSkillCollectionAgents = ({
  collectionId,
  agents,
}: {
  collectionId: EntityId;
  agents: IdRef[];
}) =>
  axios
    .put<void>(`${SKILL_COLLECTIONS}/${id(collectionId)}/agents`, { agents })
    .then(() => undefined);
