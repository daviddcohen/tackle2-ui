import { generatePath } from "react-router";

import { DevPaths } from "@app/Paths";
import { EntityId, SkillAssociation } from "@app/agentic";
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
