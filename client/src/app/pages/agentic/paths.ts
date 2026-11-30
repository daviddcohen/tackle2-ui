import { generatePath } from "react-router-dom";

import { DevPaths } from "@app/Paths";
import { EntityId, SkillAssociation } from "@app/agentic";
import { Archetype } from "@app/api/models";
import { serializeFilterUrlParams } from "@app/hooks/table-controls";
import {
  BreadcrumbEntry,
  LinkTarget,
  breadcrumbTo,
} from "@app/hooks/useBreadcrumbs";
import { applicationSkillsPath } from "@app/pages/applications/paths";
import {
  archetypePath,
  targetProfileOwnerPath,
} from "@app/pages/archetypes/paths";

export const planRunPath = (runId: EntityId) =>
  generatePath(DevPaths.planRunDetails, { runId });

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

/**
 * The inventory filtered by the Migration plan filter: exactly the
 * applications counted in `applicationImpact.matching`. The filter is set
 * even when the inventory is an ancestor crumb, whose saved view would
 * otherwise come back without it.
 */
export const planApplicationsLocation = (
  planId: EntityId,
  trail: BreadcrumbEntry[]
): LinkTarget => {
  const target = breadcrumbTo(DevPaths.applications, "", trail);
  return {
    ...target,
    to: {
      ...target.to,
      search: `?${new URLSearchParams({
        filters:
          serializeFilterUrlParams({ migrationPlan: [planId] }).filters ?? "",
      })}`,
    },
  };
};
