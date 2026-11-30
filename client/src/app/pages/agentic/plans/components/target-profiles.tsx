import * as React from "react";
import { Trans, useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { Button, List, ListItem, Popover } from "@patternfly/react-core";
import textStyles from "@patternfly/react-styles/css/utilities/Text/text";

import { MigrationPath } from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { EmptyTextMessage } from "@app/components/EmptyTextMessage";
import {
  BreadcrumbEntry,
  LinkTarget,
  breadcrumbTo,
} from "@app/hooks/useBreadcrumbs";
import { targetProfilePath } from "@app/pages/archetypes/paths";

import { LinkLabels } from "../../components/detail-section";

type LinkTo = (pathname: string) => LinkTarget;

/**
 * "Quarkus 3.x (Java EE Application)": the profile name links to the
 * target profile on its archetype's Target profiles page; the archetype is
 * plain text.
 */
const TargetProfilePath: React.FC<{
  path: MigrationPath;
  linkTo: LinkTo;
}> = ({ path: { archetype, targetProfile }, linkTo }) => (
  <Trans
    i18nKey="agentic.plan.targetProfilePath"
    values={{ profile: targetProfile.name, archetype: archetype.name }}
    components={{
      profileLink: (
        <Link {...linkTo(targetProfilePath(archetype.id, targetProfile.id))} />
      ),
    }}
  />
);

/**
 * The target profiles that use a plan: "Unavailable" when the server does
 * not report them (or `targetProfilePlans` is off), "Not assigned" for none,
 * the one path inline, or a "{n} target profiles" count that opens a
 * popover listing every path.
 */
export const TargetProfilesCell: React.FC<{
  planName: string;
  /** Undefined: the server does not report them (unknown, not none). */
  migrationPaths: MigrationPath[] | undefined;
  linkTo: LinkTo;
}> = ({ planName, migrationPaths, linkTo }) => {
  const { t } = useTranslation();
  const paths = capabilities.targetProfilePlans ? migrationPaths : undefined;
  if (paths == null) {
    return <EmptyTextMessage message={t("agentic.common.unavailable")} />;
  }
  if (paths.length === 0) {
    return <EmptyTextMessage message={t("agentic.execution.notAssigned")} />;
  }
  if (paths.length === 1) {
    return <TargetProfilePath path={paths[0]} linkTo={linkTo} />;
  }
  return (
    <Popover
      headerContent={t("agentic.plan.targetProfilesOfPlan", {
        plan: planName,
      })}
      closeBtnAriaLabel={t("actions.close")}
      bodyContent={
        <List isPlain>
          {paths.map((path) => (
            <ListItem key={`${path.archetype.id}-${path.targetProfile.id}`}>
              <TargetProfilePath path={path} linkTo={linkTo} />
            </ListItem>
          ))}
        </List>
      }
    >
      <Button variant="link" isInline className={textStyles.textNowrap}>
        {t("agentic.plan.targetProfileCount", {
          count: paths.length,
        })}
      </Button>
    </Popover>
  );
};

/**
 * The plan page's Target profiles fact: every migration path that uses the
 * plan as link labels ("Quarkus 3.x (Java EE Application)"), "Not assigned"
 * when no target profile uses it, or "Unavailable" when the server does not
 * report them. The plan page leaves the fact out while `targetProfilePlans`
 * is off.
 */
export const TargetProfilesFact: React.FC<{
  migrationPaths: MigrationPath[] | undefined;
  linkCrumbs: BreadcrumbEntry[];
}> = ({ migrationPaths, linkCrumbs }) => {
  const { t } = useTranslation();
  const paths = capabilities.targetProfilePlans ? migrationPaths : undefined;
  if (paths == null) {
    return <EmptyTextMessage message={t("agentic.common.unavailable")} />;
  }
  if (paths.length === 0) {
    // A plan no target profile uses runs when someone picks it: "Not
    // assigned", not a failed read.
    return <EmptyTextMessage message={t("agentic.execution.notAssigned")} />;
  }
  return (
    <LinkLabels
      items={paths.map(({ archetype, targetProfile }) => ({
        id: `${archetype.id}-${targetProfile.id}`,
        name: t("agentic.skill.targetProfileOption", {
          profile: targetProfile.name,
          archetype: archetype.name,
        }),
        to: breadcrumbTo(
          targetProfilePath(archetype.id, targetProfile.id),
          "",
          linkCrumbs
        ),
      }))}
    />
  );
};
