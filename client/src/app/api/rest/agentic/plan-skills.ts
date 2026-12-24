import axios from "axios";

import {
  EntityId,
  PlanSkillSources,
  ResolvePlanSkillsRequest,
  ResolvePlanSkillsResponse,
  SkillPlansResponse,
  composePlanSkills,
  composeSkillPlans,
} from "../../../agentic";
import {
  toAgentUse,
  toMigrationPlan,
  toResolvedSkills,
  toSkill,
  toSkillCollection,
} from "../../../agentic/adapters";
import { capabilities } from "../../../agentic/capabilities";
import type { TargetProfileWorkflowRequest } from "../../agentic/proposed";

import { notServed } from "./errors";
import { readWorkflows } from "./execution-common";
import { readAllAgents, readSkillCards, readSkillCollections } from "./lists";
import { PROPOSED_AGENTIC_PATHS as P, pathOf } from "./paths";

export const resolvePlanSkills = (
  request: ResolvePlanSkillsRequest
): Promise<ResolvePlanSkillsResponse> =>
  !capabilities.planSkillResolve
    ? Promise.reject(notServed(P.workflowSkillsResolve, "NotFound"))
    : axios
        .post<ResolvePlanSkillsResponse>(P.workflowSkillsResolve, request)
        .then(({ data }) => toResolvedSkills(data));

export const assignPlanToTargetProfile = ({
  archetypeId,
  targetProfileId,
  planId,
}: {
  archetypeId: number;
  targetProfileId: number;
  planId: EntityId;
}): Promise<void> =>
  !capabilities.targetProfilePlans
    ? Promise.reject(notServed(P.targetProfileWorkflow, "NotFound"))
    : axios
        .put(
          pathOf(P.targetProfileWorkflow, {
            id: archetypeId,
            profile: targetProfileId,
          }),
          { name: planId } satisfies TargetProfileWorkflowRequest
        )
        .then(() => undefined);

/**
 * The request names the plan, so that the Hub can leave a target profile alone
 * when another user has given it another plan.
 */
export const unassignPlanFromTargetProfile = ({
  archetypeId,
  targetProfileId,
  planId,
}: {
  archetypeId: number;
  targetProfileId: number;
  planId: EntityId;
}): Promise<void> =>
  !capabilities.targetProfilePlans
    ? Promise.reject(notServed(P.targetProfileWorkflow, "NotFound"))
    : axios
        .delete(
          pathOf(P.targetProfileWorkflow, {
            id: archetypeId,
            profile: targetProfileId,
          }),
          { params: { name: planId } satisfies TargetProfileWorkflowRequest }
        )
        .then(() => undefined);

/**
 * One failed read fails all, because a partial answer would list fewer skills
 * than a stage gets.
 */
export const readPlanSkillSources = async (): Promise<PlanSkillSources> => {
  const [agents, collections, cards] = await Promise.all([
    readAllAgents(),
    readSkillCollections(),
    readSkillCards(),
  ]);
  return {
    agents: agents.map(toAgentUse),
    collections: collections.map((collection) => toSkillCollection(collection)),
    skills: cards.map((card) => toSkill(card)),
  };
};

export const getComposedPlanSkills = async (
  request: ResolvePlanSkillsRequest
): Promise<ResolvePlanSkillsResponse> =>
  composePlanSkills(request, await readPlanSkillSources());

export const getComposedSkillPlans = async (
  skillId: EntityId
): Promise<SkillPlansResponse> => {
  const [workflows, sources] = await Promise.all([
    readWorkflows(),
    readPlanSkillSources(),
  ]);
  return composeSkillPlans(
    skillId,
    workflows.map((workflow) => toMigrationPlan(workflow)),
    sources
  );
};
