import axios from "axios";

import {
  EntityId,
  ResolvePlanSkillsRequest,
  ResolvePlanSkillsResponse,
} from "../../../agentic";
import { capabilities } from "../../../agentic/capabilities";
import type {
  TargetProfileWorkflowRequest,
  WorkflowSkillsResolution,
  WorkflowSkillsResolveRequest,
} from "../../agentic/proposed";

import { hubCall, notServed } from "./errors";
import { PROPOSED_AGENTIC_PATHS as P, pathOf } from "./paths";

// ---------------------------------------------------------------------------
// What a plan resolves to and which target profiles use it: proposed routes
// only. The controller resolves skills only when a stage's AgentRun starts,
// and a Hub TargetProfile has no workflow reference.
// ---------------------------------------------------------------------------

/**
 * The skills a draft (or saved) plan resolves to, per stage and for every
 * stage, each with where it comes from and whether the draft's
 * `excludedSkills` turns it off (`planSkillResolve`). Reads only; a full
 * `MigrationPlanRequest` is a valid body. Without `planSkillResolve` it
 * rejects with a NotFound and sends nothing: the readers show a 404 as
 * skills the server does not report.
 */
export const resolvePlanSkills = (
  request: ResolvePlanSkillsRequest
): Promise<ResolvePlanSkillsResponse> =>
  !capabilities.planSkillResolve
    ? Promise.reject(notServed(P.workflowSkillsResolve, "NotFound"))
    : hubCall(() =>
        axios
          .post<WorkflowSkillsResolution>(
            P.workflowSkillsResolve,
            request satisfies WorkflowSkillsResolveRequest
          )
          .then(({ data }) => data)
      );

/**
 * Makes `planId` the plan one target profile of an archetype uses
 * (`targetProfilePlans`). Only that profile changes; a plan's
 * `migrationPaths` are derived from every profile that uses it.
 */
export const assignPlanToTargetProfile = ({
  archetypeId,
  targetProfileId,
  planId,
}: {
  archetypeId: number;
  targetProfileId: number;
  planId: EntityId;
}): Promise<void> =>
  hubCall(() =>
    axios
      .put(
        pathOf(P.targetProfileWorkflow, {
          id: archetypeId,
          profile: targetProfileId,
        }),
        { name: planId } satisfies TargetProfileWorkflowRequest
      )
      .then(() => undefined)
  );
