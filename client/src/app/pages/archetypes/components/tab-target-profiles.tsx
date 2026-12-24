import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import {
  Bullseye,
  EmptyState,
  EmptyStateBody,
  EmptyStateFooter,
  Flex,
  Stack,
} from "@patternfly/react-core";
import { CubesIcon } from "@patternfly/react-icons";
import spacing from "@patternfly/react-styles/css/utilities/Spacing/spacing";
import { Table, Tbody, Td, Th, Thead, Tr } from "@patternfly/react-table";

import { Archetype } from "@app/api/models";
import { useHasSomeScopes } from "@app/auth";
import { EmptyTextMessage } from "@app/components/EmptyTextMessage";
import { DrawerTabContent } from "@app/components/detail-drawer";
import { LabelsFromItems } from "@app/components/labels/labels-from-items/labels-from-items";
import {
  targetProfilePath,
  targetProfilesPath,
} from "@app/pages/archetypes/paths";
import { archetypesWriteScopes } from "@app/scopes";

import { useTargetProfilePlans } from "../hooks/useTargetProfilePlans";

import { AssignedMigrationPlan } from "./assigned-migration-plan";

export interface TabTargetProfilesProps {
  archetype: Archetype;
}

/**
 * The archetype drawer's list of target profiles. The drawer is narrow, so
 * where plans can be shown, the plan takes the place of the generators and the
 * analysis profile.
 */
export const TabTargetProfiles: React.FC<TabTargetProfilesProps> = ({
  archetype,
}) => {
  const { t } = useTranslation();
  const plans = useTargetProfilePlans();
  const profiles = archetype?.profiles || [];

  const canManage = useHasSomeScopes(archetypesWriteScopes);
  const pageLinkText = canManage
    ? t("actions.manageTargetProfiles")
    : t("actions.viewTargetProfiles");
  if (profiles.length === 0) {
    return (
      <Bullseye>
        <EmptyState
          headingLevel="h4"
          icon={CubesIcon}
          titleText={t("message.noTargetProfilesTitle")}
        >
          <EmptyStateBody>
            {t("message.noTargetProfilesDescription")}
          </EmptyStateBody>
          <EmptyStateFooter>
            <Link to={targetProfilesPath(archetype.id)}>{pageLinkText}</Link>
          </EmptyStateFooter>
        </EmptyState>
      </Bullseye>
    );
  }

  return (
    <DrawerTabContent>
      <Stack hasGutter className={spacing.mtMd}>
        <Flex justifyContent={{ default: "justifyContentFlexEnd" }}>
          <Link to={targetProfilesPath(archetype.id)}>{pageLinkText}</Link>
        </Flex>
        <Table aria-label={t("terms.targetProfiles")} variant="compact">
          <Thead>
            <Tr>
              <Th>{t("terms.name")}</Th>
              {plans.canShow ? (
                <Th>{t("agentic.entity.migrationPlan")}</Th>
              ) : (
                <>
                  <Th>{t("terms.generators")}</Th>
                  <Th>{t("terms.analysisProfile")}</Th>
                </>
              )}
            </Tr>
          </Thead>
          <Tbody>
            {profiles.map((profile) => (
              <Tr key={profile.id}>
                <Td width={plans.canShow ? 50 : 25} dataLabel={t("terms.name")}>
                  <Link to={targetProfilePath(archetype.id, profile.id)}>
                    {profile.name}
                  </Link>
                </Td>
                {plans.canShow ? (
                  <Td width={50} dataLabel={t("agentic.entity.migrationPlan")}>
                    <AssignedMigrationPlan
                      plan={plans.getAssignedPlan(profile.id)}
                      isLoading={plans.isLoading}
                      isError={plans.isError}
                    />
                  </Td>
                ) : (
                  <>
                    <Td width={40} dataLabel={t("terms.generators")}>
                      <LabelsFromItems items={profile.generators} />
                    </Td>
                    <Td width={35} dataLabel={t("terms.analysisProfile")}>
                      {profile.analysisProfile?.name ?? (
                        <EmptyTextMessage message={t("terms.notAssigned")} />
                      )}
                    </Td>
                  </>
                )}
              </Tr>
            ))}
          </Tbody>
        </Table>
      </Stack>
    </DrawerTabContent>
  );
};
