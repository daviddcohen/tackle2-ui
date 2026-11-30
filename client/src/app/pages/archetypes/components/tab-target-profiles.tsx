import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import {
  Button,
  EmptyState,
  EmptyStateActions,
  EmptyStateBody,
  EmptyStateFooter,
  Split,
  SplitItem,
  Stack,
  StackItem,
} from "@patternfly/react-core";
import spacing from "@patternfly/react-styles/css/utilities/Spacing/spacing";
import textStyles from "@patternfly/react-styles/css/utilities/Text/text";
import { Table, Tbody, Td, Th, Thead, Tr } from "@patternfly/react-table";

import { Archetype } from "@app/api/models";
import { useHasSomeScopes } from "@app/auth";
import { EmptyTextMessage } from "@app/components/EmptyTextMessage";
import { DrawerTabContent } from "@app/components/detail-drawer";
import { LabelsFromItems } from "@app/components/labels/labels-from-items/labels-from-items";
import { LinkTarget } from "@app/hooks/useBreadcrumbs";
import { useLinkComponent } from "@app/hooks/useLinkComponent";
import {
  targetProfilePath,
  targetProfilesPath,
} from "@app/pages/archetypes/paths";
import { archetypesWriteScopes } from "@app/scopes";

import { useCanShowTargetProfilePlans } from "../hooks/useTargetProfilePlans";

import {
  TargetProfilePlansDescription,
  TargetProfilePlansTable,
  useTargetProfilePlansEmptyBody,
} from "./target-profile-plans-tab";

export interface TabTargetProfilesProps {
  archetype: Archetype;
  /** A link from the drawer that keeps the page's trail. */
  linkTo: (pathname: string) => LinkTarget;
}

/**
 * The archetype's target profiles, each linking to its row on the target
 * profiles page, with a way there to manage them.
 */
export const TabTargetProfiles: React.FC<TabTargetProfilesProps> = ({
  archetype,
  linkTo,
}) => {
  const { t } = useTranslation();
  const canManage = useHasSomeScopes(archetypesWriteScopes);
  const ManageLink = useLinkComponent(linkTo(targetProfilesPath(archetype.id)));
  const emptyCreateBody = useTargetProfilePlansEmptyBody();
  const hasPlans = useCanShowTargetProfilePlans();
  const profiles = archetype.profiles ?? [];

  const manageButton = canManage ? (
    <Button
      variant="link"
      isInline
      component={ManageLink}
      className={textStyles.textNowrap}
    >
      {t("actions.manageTargetProfiles")}
    </Button>
  ) : null;

  if (profiles.length === 0) {
    return (
      <DrawerTabContent>
        <EmptyState
          headingLevel="h3"
          titleText={t("message.targetProfilesEmptyTitle")}
          variant="sm"
        >
          <EmptyStateBody>
            {canManage
              ? (emptyCreateBody ?? t("message.targetProfilesEmptyCreate"))
              : t("message.targetProfilesEmptyReadOnly")}
          </EmptyStateBody>
          {canManage && (
            <EmptyStateFooter>
              <EmptyStateActions>
                <Button variant="link" component={ManageLink}>
                  {t("actions.manageTargetProfiles")}
                </Button>
              </EmptyStateActions>
            </EmptyStateFooter>
          )}
        </EmptyState>
      </DrawerTabContent>
    );
  }

  return (
    <DrawerTabContent>
      <Stack hasGutter className={spacing.mtMd}>
        {(hasPlans || manageButton) && (
          <StackItem>
            <Split hasGutter>
              <SplitItem isFilled>
                {hasPlans && <TargetProfilePlansDescription />}
              </SplitItem>
              {manageButton && <SplitItem>{manageButton}</SplitItem>}
            </Split>
          </StackItem>
        )}
        <StackItem>
          {hasPlans ? (
            <TargetProfilePlansTable archetype={archetype} linkTo={linkTo} />
          ) : (
            <Table aria-label={t("terms.targetProfiles")} variant="compact">
              <Thead>
                <Tr>
                  <Th>{t("terms.name")}</Th>
                  <Th>{t("terms.generators")}</Th>
                  <Th>{t("terms.analysisProfile")}</Th>
                </Tr>
              </Thead>
              <Tbody>
                {profiles.map((profile) => (
                  <Tr key={profile.id}>
                    <Td dataLabel={t("terms.name")}>
                      <Link
                        {...linkTo(targetProfilePath(archetype.id, profile.id))}
                      >
                        {profile.name}
                      </Link>
                    </Td>
                    <Td dataLabel={t("terms.generators")}>
                      <LabelsFromItems items={profile.generators} />
                    </Td>
                    <Td dataLabel={t("terms.analysisProfile")}>
                      {profile.analysisProfile?.name ?? (
                        <EmptyTextMessage message={t("terms.notAssigned")} />
                      )}
                    </Td>
                  </Tr>
                ))}
              </Tbody>
            </Table>
          )}
        </StackItem>
      </Stack>
    </DrawerTabContent>
  );
};
