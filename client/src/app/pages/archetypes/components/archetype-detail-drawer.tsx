import "./archetype-detail-drawer.css";
import * as React from "react";
import { useTranslation } from "react-i18next";
import {
  Content,
  Tab,
  TabTitleText,
  Tabs,
  Title,
} from "@patternfly/react-core";
import spacing from "@patternfly/react-styles/css/utilities/Spacing/spacing";

import { Archetype } from "@app/api/models";
import { PageDrawerContent } from "@app/components/PageDrawerContext";
import {
  DrawerTabContent,
  DrawerTabsContainer,
  NoEntitySelected,
} from "@app/components/detail-drawer";
import { ReviewFields } from "@app/components/detail-drawer/review-fields";
import { useUrlParams } from "@app/hooks/useUrlParams";
import { ManageSkillsTarget } from "@app/pages/agentic/components/manage-skills-modal";

import { TabDetailsContent } from "./tab-details-content";
import { TabTargetProfiles } from "./tab-target-profiles";

interface IArchetypeDetailDrawerProps {
  onCloseClick: () => void;
  archetype: Archetype | null;
  onManageSkills: (target: ManageSkillsTarget) => void;
}

/** The URL stores the number of the open tab. */
enum TabKey {
  Details = 0,
  TargetProfiles,
  Reviews,
}

const ArchetypeDetailDrawer: React.FC<IArchetypeDetailDrawerProps> = ({
  onCloseClick,
  archetype,
  onManageSkills,
}) => {
  const { t } = useTranslation();
  // The first tab is left out of the URL, so a closed drawer adds nothing to
  // it.
  const [activeTabKey, setActiveTabKey] = useUrlParams<TabKey, "ar", "tab">({
    persistenceKeyPrefix: "ar",
    keys: ["tab"],
    defaultValue: TabKey.Details,
    serialize: (tab) => ({ tab: tab === TabKey.Details ? null : String(tab) }),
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
        <Content>
          <Content component="small" className={spacing.mb_0}>
            {t("titles.archetypeDrawer")}
          </Content>
          <Title headingLevel="h2" size="lg" className={spacing.mtXs}>
            {archetype ? archetype.name : t("message.noArchetypeSelected")}
          </Title>
        </Content>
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
                onManageSkills={onManageSkills}
              />
            </Tab>
            <Tab
              eventKey={TabKey.TargetProfiles}
              title={<TabTitleText>{t("terms.targetProfiles")}</TabTitleText>}
            >
              <TabTargetProfiles archetype={archetype} />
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
