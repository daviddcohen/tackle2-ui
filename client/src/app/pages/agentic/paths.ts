import { generatePath } from "react-router";

import { DevPaths } from "@app/Paths";
import { EntityId, SkillAssociation, StageRun } from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { Archetype } from "@app/api/models";
import { applicationSkillsPath } from "@app/pages/applications/paths";
import {
  archetypePath,
  targetProfileOwnerPath,
} from "@app/pages/archetypes/paths";

/** A migration plan's Target profiles tab. */
export const planTargetProfilesPath = (planId: EntityId) =>
  `${generatePath(DevPaths.migrationPlanDetails, {
    planId: String(planId),
  })}?tab=target-profiles`;

/** A plan run's page, by its name. */
export const planRunPath = (name: string) =>
  generatePath(DevPaths.planRunDetails, { planRunName: name });

/** A stage of a plan run: one agent run. */
export const stageRunPath = (name: string, stageId: string) =>
  generatePath(DevPaths.stageRunDetails, { planRunName: name, stageId });

/**
 * Where "Review stage" opens a stage of a plan run. A failure is read in the
 * saved log, where the server reports logs; without them, and for a stage
 * that waits for approval, the page opens on Details.
 */
export const reviewStagePath = (
  name: string,
  { stageId, status }: Pick<StageRun, "stageId" | "status">
) =>
  status === "Failed" && capabilities.agentRunLogs
    ? `${stageRunPath(name, stageId)}?tab=logs`
    : stageRunPath(name, stageId);

/**
 * Where a skill's attachment is edited: the agent page, the archetype
 * drawer (its Details tab lists the skills), the target profile on its
 * archetype's page, the application's Skills tab.
 */
export const skillAssociationPath = (
  association: SkillAssociation,
  archetypes: Archetype[]
) => {
  switch (association.scope) {
    case "agent":
      return generatePath(DevPaths.agentDetails, {
        agentId: association.resource.id,
      });
    case "application":
      return applicationSkillsPath(association.resource.id);
    case "archetype":
      return archetypePath(association.resource.id);
    case "targetProfile":
      return targetProfileOwnerPath(association.resource.id, archetypes);
  }
};
