import * as React from "react";
import { Trans, useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { Content, List, ListItem } from "@patternfly/react-core";
import textStyles from "@patternfly/react-styles/css/utilities/Text/text";

import { ApplicationMigrationPath } from "@app/agentic";
import { LinkTarget } from "@app/hooks/useBreadcrumbs";
import { targetProfilePath } from "@app/pages/archetypes/paths";

import { planTo } from "./links";
import { LinkTo } from "./types";

/**
 * Every migration path of an application without a default, one per line:
 * "Quarkus 3.x: Java EE to Quarkus", the profile and the plan linked, "Not
 * assigned" for a profile without a plan. The archetype follows the profile
 * ("Quarkus 3.x (Java EE Application)") only when the paths span several
 * archetypes; otherwise the Archetype fact above names it. With several
 * plans to run, a note says a run picks one.
 */
export const MigrationPathsFact: React.FC<{
  paths: ApplicationMigrationPath[];
  to: (path: string) => LinkTarget;
  linkTo: LinkTo;
}> = ({ paths, to, linkTo }) => {
  const { t } = useTranslation();
  const runnableCount = paths.filter(({ plan }) => plan != null).length;
  const isOneArchetype =
    new Set(paths.map(({ archetype }) => archetype.id)).size === 1;
  return (
    <>
      <List isPlain>
        {paths.map(({ archetype, targetProfile, plan }) => (
          <ListItem key={`${archetype.id}-${targetProfile.id}`}>
            <Trans
              i18nKey={
                isOneArchetype
                  ? "agentic.execution.migrationPathPlanOneArchetype"
                  : "agentic.execution.migrationPathPlan"
              }
              values={{
                profile: targetProfile.name,
                archetype: archetype.name,
                plan: plan?.name ?? t("terms.notAssigned"),
              }}
              components={{
                profileLink: (
                  <Link
                    {...to(targetProfilePath(archetype.id, targetProfile.id))}
                  />
                ),
                planLink:
                  plan != null ? (
                    <Link {...planTo(plan.id, linkTo)} />
                  ) : (
                    <i className={textStyles.textColorSubtle} />
                  ),
              }}
            />
          </ListItem>
        ))}
      </List>
      {runnableCount > 1 && (
        <Content component="small" className={textStyles.textColorSubtle}>
          {t("agentic.execution.migrationPathsNote")}
        </Content>
      )}
    </>
  );
};
