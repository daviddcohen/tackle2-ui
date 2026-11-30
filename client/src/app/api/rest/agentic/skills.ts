import axios from "axios";

import {
  EntityId,
  IdRef,
  Skill,
  SkillPlansResponse,
  SkillRequest,
  WithId,
} from "../../../agentic";

import { AGENTIC_ENDPOINTS, id } from "./paths";

const {
  skills: SKILLS,
  archetypes: ARCHETYPES,
  applications: APPLICATIONS,
} = AGENTIC_ENDPOINTS;

// ---------------------------------------------------------------------------
// Skills. Real backend: exists. `/hub/agentic/skills[/:name]` (SkillCard CRD).
// Source type is implicit in the CRD (`spec.inline` | `spec.source` |
// `spec.image`). Associations: the `agent` scope is the reverse of
// `Agent.spec.skillCards`; archetype, target profile and application scopes
// are missing (Hub-owned relationship, needs a contract).
// ---------------------------------------------------------------------------

export const getSkills = () =>
  axios.get<Skill[]>(SKILLS).then(({ data }) => data);

export const getSkillById = (skillId: EntityId) =>
  axios.get<Skill>(`${SKILLS}/${id(skillId)}`).then(({ data }) => data);

/**
 * The migration plans whose resolved skills include the Skill, with its
 * sources and whether each plan excludes it: the plan skill resolution
 * (`resolvePlanSkills`) of every saved Plan, keyed by the Skill. Real backend:
 * missing (the same family as the proposed resolve endpoint; for example
 * `GET /hub/agentic/skills/:name/workflows`).
 */
export const getSkillPlans = (skillId: EntityId) =>
  axios
    .get<SkillPlansResponse>(`${SKILLS}/${id(skillId)}/plans`)
    .then(({ data }) => data);

export const createSkill = (request: SkillRequest) =>
  axios.post<Skill>(SKILLS, request).then(({ data }) => data);

export const updateSkill = ({
  id: skillId,
  ...request
}: WithId<SkillRequest>) =>
  axios.put<void>(`${SKILLS}/${id(skillId)}`, request).then(() => undefined);

export const deleteSkill = (skillId: EntityId) =>
  axios.delete<void>(`${SKILLS}/${id(skillId)}`).then(() => undefined);

// ---------------------------------------------------------------------------
// Skill associations edited from the associated entity. Each PUT replaces the
// set and answers 204; the next `getSkills` shows it in `associations`.
// Real backend: missing. The Hub has no table for archetype, target profile
// or application Skill associations (needs a join table and these
// sub-resources, modeled on Hub `PUT /applications/:id/tags`).
// ---------------------------------------------------------------------------

export const updateArchetypeSkills = ({
  archetypeId,
  skills,
}: {
  archetypeId: number;
  skills: IdRef[];
}) =>
  axios
    .put<void>(`${ARCHETYPES}/${archetypeId}/skills`, { skills })
    .then(() => undefined);

export const updateTargetProfileSkills = ({
  archetypeId,
  targetProfileId,
  skills,
}: {
  archetypeId: number;
  targetProfileId: number;
  skills: IdRef[];
}) =>
  axios
    .put<void>(
      `${ARCHETYPES}/${archetypeId}/target-profiles/${targetProfileId}/skills`,
      { skills }
    )
    .then(() => undefined);

export const updateApplicationSkills = ({
  applicationId,
  skills,
}: {
  applicationId: number;
  skills: IdRef[];
}) =>
  axios
    .put<void>(`${APPLICATIONS}/${applicationId}/skills`, { skills })
    .then(() => undefined);
