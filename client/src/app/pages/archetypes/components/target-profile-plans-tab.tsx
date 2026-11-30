import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { Content } from "@patternfly/react-core";
import textStyles from "@patternfly/react-styles/css/utilities/Text/text";
import { Table, Tbody, Td, Th, Thead, Tr } from "@patternfly/react-table";

import { isAgenticEnabled } from "@app/Constants";
import { capabilities } from "@app/agentic/capabilities";
import type { Archetype } from "@app/api/models";
import { LinkTarget } from "@app/hooks/useBreadcrumbs";
import { targetProfilePath } from "@app/pages/archetypes/paths";

import { useTargetProfilePlans } from "../hooks/useTargetProfilePlans";

import { AssignedMigrationPlan } from "./assigned-migration-plan";

/** The empty state for those who can create, with the plan step. */
export const useTargetProfilePlansEmptyBody = () => {
  const { t } = useTranslation();
  return isAgenticEnabled && capabilities.targetProfilePlans
    ? t("agentic.archetype.noTargetProfilesBody")
    : undefined;
};

/** What a target profile is for, above the table. */
export const TargetProfilePlansDescription: React.FC = () => {
  const { t } = useTranslation();
  return (
    <Content component="p" className={textStyles.textColorSubtle}>
      {t("agentic.archetype.targetProfilesTabDescription")}
    </Content>
  );
};

/**
 * What the agentic API changes in the archetype drawer's Target profiles
 * tab: each profile with the migration plan it uses, in place of its
 * generators and analysis profile, which stay on the full page. Shown only
 * where `useCanShowTargetProfilePlans` allows: without the agentic API, on a
 * server whose plans do not record their target profiles
 * (`targetProfilePlans`), and for a user who may not read plans, the tab
 * keeps upstream's table, never a Migration plan column that reads
 * "Unavailable" in every row.
 */
export const TargetProfilePlansTable: React.FC<{
  archetype: Archetype;
  linkTo: (pathname: string) => LinkTarget;
}> = ({ archetype, linkTo }) => {
  const { t } = useTranslation();
  const { getAssignedPlan, isLoading, isError, isUnavailable } =
    useTargetProfilePlans(archetype.id);
  return (
    <Table aria-label={t("terms.targetProfiles")} variant="compact">
      <Thead>
        <Tr>
          <Th width={50}>{t("terms.targetProfile")}</Th>
          <Th>{t("agentic.entity.migrationPlan")}</Th>
        </Tr>
      </Thead>
      <Tbody>
        {(archetype.profiles ?? []).map((profile) => (
          <Tr key={profile.id}>
            <Td dataLabel={t("terms.targetProfile")}>
              <Link {...linkTo(targetProfilePath(archetype.id, profile.id))}>
                {profile.name}
              </Link>
            </Td>
            <Td dataLabel={t("agentic.entity.migrationPlan")}>
              <AssignedMigrationPlan
                plan={getAssignedPlan(profile.id)}
                isLoading={isLoading}
                isError={isError}
                isUnavailable={isUnavailable}
                linkTo={linkTo}
              />
            </Td>
          </Tr>
        ))}
      </Tbody>
    </Table>
  );
};
