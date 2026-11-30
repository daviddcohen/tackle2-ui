import * as React from "react";
import { useTranslation } from "react-i18next";
import { parsePath } from "react-router-dom";
import {
  Content,
  Stack,
  StackItem,
  Tab,
  TabTitleText,
  Tabs,
  Title,
} from "@patternfly/react-core";
import spacing from "@patternfly/react-styles/css/utilities/Spacing/spacing";

import { Paths } from "@app/Paths";
import { Archetype } from "@app/api/models";
import { BreadCrumbPath } from "@app/components/BreadCrumbPath";
import { PageDrawerContent } from "@app/components/PageDrawerContext";
import {
  DrawerTabContent,
  DrawerTabsContainer,
  NoEntitySelected,
} from "@app/components/detail-drawer";
import { ReviewFields } from "@app/components/detail-drawer/review-fields";
import { BreadcrumbEntry, LinkTarget } from "@app/hooks/useBreadcrumbs";
import { useUrlParams } from "@app/hooks/useUrlParams";
import { ManageSkillsTarget } from "@app/pages/agentic/components/manage-skills-modal";

import { TabDetailsContent } from "./tab-details-content";
import { TabTargetProfiles } from "./tab-target-profiles";

/** The drawer's tabs, in order; the URL stores the number (`ar:tab`). */
enum TabKey {
  Details = 0,
  TargetProfiles,
  Reviews,
}

interface IArchetypeDetailDrawerProps {
  breadcrumbs: BreadcrumbEntry[];
  /** A link from the drawer that keeps the page's trail. */
  linkTo: (pathname: string) => LinkTarget;
  onCloseClick: () => void;
  archetype: Archetype | null;
  /** Opens the page's Manage skills modal for the archetype (Details tab). */
  onManageSkills: (target: ManageSkillsTarget) => void;
}

const ArchetypeDetailDrawer: React.FC<IArchetypeDetailDrawerProps> = ({
  breadcrumbs,
  linkTo,
  onCloseClick,
  archetype,
  onManageSkills,
}) => {
  const { t } = useTranslation();
  // The title is the leaf, so the trail shows ancestors only, and none when
  // the only ancestor is the Archetypes list behind the drawer.
  const ancestors = breadcrumbs
    .slice(0, -1)
    .filter(
      (crumb): crumb is BreadcrumbEntry & { path: string } => !!crumb.path
    );
  const showAncestors = !(
    ancestors.length === 0 ||
    (ancestors.length === 1 &&
      parsePath(ancestors[0].path).pathname === Paths.archetypes)
  );
  const [activeTabKey, setActiveTabKey] = useUrlParams<TabKey, "ar", "tab">({
    persistenceKeyPrefix: "ar",
    keys: ["tab"],
    defaultValue: TabKey.Details,
    serialize: (tab) => ({ tab: String(tab) }),
    deserialize: ({ tab }) => {
      const value = Number(tab);
      return [TabKey.Details, TabKey.TargetProfiles, TabKey.Reviews].includes(
        value
      )
        ? value
        : TabKey.Details;
    },
  });

  return (
    <PageDrawerContent
      isExpanded={!!archetype}
      onCloseClick={onCloseClick}
      pageKey="archetype-details"
      header={
        <Stack hasGutter>
          {archetype && showAncestors && (
            <StackItem>
              <BreadCrumbPath breadcrumbs={ancestors} ancestorsOnly />
            </StackItem>
          )}
          <StackItem>
            <Content>
              <Content component="small" className={spacing.mb_0}>
                {t("titles.archetypeDrawer")}
              </Content>
              <Title headingLevel="h2" size="lg" className={spacing.mtXs}>
                {archetype ? archetype.name : t("message.noArchetypeSelected")}
              </Title>
            </Content>
          </StackItem>
        </Stack>
      }
    >
      {archetype ? (
        <DrawerTabsContainer>
          <Tabs
            activeKey={activeTabKey}
            onSelect={(_event, tabKey) => setActiveTabKey(tabKey as TabKey)}
          >
            <Tab
              eventKey={TabKey.Details}
              title={<TabTitleText>{t("terms.details")}</TabTitleText>}
            >
              <TabDetailsContent
                archetype={archetype}
                linkTo={linkTo}
                onManageSkills={onManageSkills}
              />
            </Tab>
            <Tab
              eventKey={TabKey.TargetProfiles}
              title={<TabTitleText>{t("terms.targetProfiles")}</TabTitleText>}
            >
              <TabTargetProfiles archetype={archetype} linkTo={linkTo} />
            </Tab>
            <Tab
              eventKey={TabKey.Reviews}
              title={<TabTitleText>{t("terms.review")}</TabTitleText>}
            >
              <DrawerTabContent>
                <ReviewFields archetype={archetype} />
              </DrawerTabContent>
            </Tab>
          </Tabs>
        </DrawerTabsContainer>
      ) : (
        <NoEntitySelected entityName={t("terms.archetype").toLowerCase()} />
      )}
    </PageDrawerContent>
  );
};

export default ArchetypeDetailDrawer;
