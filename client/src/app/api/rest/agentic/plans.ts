import axios from "axios";

import {
  EntityId,
  MigrationPlan,
  MigrationPlanRequest,
  ResolvePlanSkillsRequest,
  ResolvePlanSkillsResponse,
  WithId,
} from "../../../agentic";

import { AGENTIC_ENDPOINTS, id } from "./paths";

const {
  plans: PLANS,
  planSkillsResolve: PLAN_SKILLS_RESOLVE,
  archetypes: ARCHETYPES,
} = AGENTIC_ENDPOINTS;

// ---------------------------------------------------------------------------
// Plans. Real backend: exists for reads and delete; create and update are
// partial. `/hub/agentic/workflows` (AgentWorkflow CRD):
// stage identity is the stage `name`; `requiresApproval` maps to
// `execution.mode: approve` (per tool call, not per stage). The migration path
// (archetype + target profiles), `applicationImpact` and
// `runCount` are missing (Hub product vocabulary / Hub-computed views;
// `runCount` can be counted client-side). `excludedSkills` and the skill
// resolve preview are missing too (proposed: per-stage
// `spec.stages[].skills.exclude[].ref` and a Hub resolve endpoint).
// ---------------------------------------------------------------------------

export const getMigrationPlans = () =>
  axios.get<MigrationPlan[]>(PLANS).then(({ data }) => data);

export const getMigrationPlanById = (planId: EntityId) =>
  axios.get<MigrationPlan>(`${PLANS}/${id(planId)}`).then(({ data }) => data);

export const createMigrationPlan = (request: MigrationPlanRequest) =>
  axios.post<MigrationPlan>(PLANS, request).then(({ data }) => data);

export const updateMigrationPlan = ({
  id: planId,
  ...request
}: WithId<MigrationPlanRequest>) =>
  axios.put<void>(`${PLANS}/${id(planId)}`, request).then(() => undefined);

export const deleteMigrationPlan = (planId: EntityId) =>
  axios.delete<void>(`${PLANS}/${id(planId)}`).then(() => undefined);

/**
 * The Skills a draft (or saved) Plan resolves to, per stage and for every
 * stage, each with where it comes from and whether the draft's
 * `excludedSkills` turns it off. Reads only;
 * a full `MigrationPlanRequest` is a valid body. Real backend: missing
 * (proposed `POST /hub/agentic/workflows/skills/resolve` with a draft
 * AgentWorkflow spec; today the controller resolves skills only when a stage's
 * AgentRun starts, from the Agent's skill cards and collections).
 */
export const resolvePlanSkills = (request: ResolvePlanSkillsRequest) =>
  axios
    .post<ResolvePlanSkillsResponse>(PLAN_SKILLS_RESOLVE, request)
    .then(({ data }) => data);

/**
 * Makes `planId` the migration plan one target profile of an archetype uses.
 * Only that profile changes; several profiles, of any archetypes, may use one
 * plan, whose `migrationPaths` the server derives. Real backend: missing (a
 * `migrationPlan` reference on the Hub `TargetProfile`).
 */
export const assignPlanToTargetProfile = ({
  archetypeId,
  targetProfileId,
  planId,
}: {
  archetypeId: number;
  targetProfileId: number;
  planId: EntityId;
}) =>
  axios
    .put<void>(
      `${ARCHETYPES}/${archetypeId}/target-profiles/${targetProfileId}/plan`,
      { planId }
    )
    .then(() => undefined);
