import * as React from "react";
import { useTranslation } from "react-i18next";
import { Content, PageSection } from "@patternfly/react-core";

import { capabilities } from "@app/agentic/capabilities";
import { PageHeader } from "@app/components/PageHeader";
import {
  DetailTabPanel,
  DetailTabs,
} from "@app/components/entity-detail/entity-detail";
import { useUrlTab } from "@app/hooks/useUrlTab";

import { SkillCollectionsTab } from "./components/skill-collections-tab";
import { SkillsTab } from "./components/skills-tab";

const SKILLS_PAGE_TABS = ["skills", "collections"] as const;
type SkillsPageTab = (typeof SKILLS_PAGE_TABS)[number];
const TAB_PREFIX = "skills-page";

const SkillsPage: React.FC = () => {
  const { t } = useTranslation();
  const [activeTab, setActiveTab] = useUrlTab<SkillsPageTab>(
    SKILLS_PAGE_TABS,
    "skills"
  );

  return (
    <>
      <PageSection hasBodyWrapper={false}>
        <PageHeader
          title={t("agentic.skill.title")}
          description={
            <Content component="p">
              {capabilities.hubScopeSkills
                ? t("agentic.skill.description")
                : t("agentic.skill.descriptionAgentsOnly")}
            </Content>
          }
          breadcrumbs={[]}
        />
      </PageSection>
      <DetailTabs
        prefix={TAB_PREFIX}
        activeKey={activeTab}
        onSelect={setActiveTab}
        ariaLabel={t("agentic.skill.tabsLabel")}
        tabs={[
          { key: "skills", title: t("agentic.skill.title") },
          { key: "collections", title: t("agentic.skillCollection.title") },
        ]}
      />
      <DetailTabPanel
        prefix={TAB_PREFIX}
        eventKey="skills"
        activeKey={activeTab}
      >
        <SkillsTab />
      </DetailTabPanel>
      <DetailTabPanel
        prefix={TAB_PREFIX}
        eventKey="collections"
        activeKey={activeTab}
      >
        <SkillCollectionsTab />
      </DetailTabPanel>
    </>
  );
};

export default SkillsPage;
