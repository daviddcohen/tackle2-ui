import * as React from "react";
import { useTranslation } from "react-i18next";
import ReactMarkdown, { Components } from "react-markdown";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import {
  ClipboardCopy,
  Content,
  FlexItem,
  PageSection,
  Panel,
  PanelMain,
  PanelMainBody,
  Tab,
  TabTitleText,
  Tabs,
  Title,
  TitleProps,
} from "@patternfly/react-core";
import textStyles from "@patternfly/react-styles/css/utilities/Text/text";

import { DevPaths } from "@app/Paths";
import { Skill, SkillCollection } from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { useHasSomeScopes } from "@app/auth";
import { EmptyTextMessage } from "@app/components/EmptyTextMessage";
import { ExternalLink } from "@app/components/ExternalLink";
import { PageHeader } from "@app/components/PageHeader";
import {
  DetailTabPanel,
  EntityDetailActions,
  EntityDetailLoading,
  EntityDetailUnavailable,
} from "@app/components/entity-detail/entity-detail";
import { markdownPFComponents } from "@app/components/markdownPFComponents";
import { breadcrumbTo, useBreadcrumbs } from "@app/hooks/useBreadcrumbs";
import { useFormModalState } from "@app/hooks/useFormModalState";
import { tabPanelId, useUrlTab } from "@app/hooks/useUrlTab";
import { useDeleteWithConfirm } from "@app/pages/agentic/components/use-delete-with-confirm";
import {
  useDeleteSkillMutation,
  useFetchAgentSkillUses,
  useFetchAgents,
  useFetchSkillById,
  useFetchSkillCollections,
  useFetchSkillPlans,
} from "@app/queries/agentic";
import { useFetchArchetypes } from "@app/queries/archetypes";
import {
  agenticAgentRunsCreateScopes,
  agenticSkillsWriteScopes,
} from "@app/scopes";
import { skillBody } from "@app/utils/skills";
import { formatDate } from "@app/utils/utils";

import { AgentTestModal } from "../../agents/components/agent-test-modal";
import {
  DetailFacts,
  DetailSection,
  DetailSections,
} from "../../components/detail-section";
import { NotReadyAlert } from "../../components/not-ready-alert";
import { SkillModal } from "../components/skill-modal";
import {
  getCollectionsContainingSkill,
  useSkillDeleteBlockedReason,
  useSkillReadOnlyReason,
} from "../skill-usage";
import { SkillUsageSummary } from "../skill-usage-summary";

import { SkillUsageTab } from "./skill-usage-tab";

const SKILL_DETAIL_TABS = ["details", "usage"] as const;
type SkillDetailTab = (typeof SKILL_DETAIL_TABS)[number];
const TAB_PREFIX = "skill-detail";

/**
 * The skill's Markdown headings sit below the page structure: its `# h1`
 * would otherwise be a second page title (h1) next to the skill name, and
 * its sections would outrank the "Content" section (h2). They are also no
 * larger than that section heading (h2 lg): h1 is lg, the rest md.
 */
type HeadingProps = { children?: React.ReactNode };
const ContentHeading: React.FC<
  HeadingProps & Pick<TitleProps, "headingLevel" | "size">
> = ({ headingLevel, size, children }) => (
  <Title headingLevel={headingLevel} size={size}>
    {children}
  </Title>
);
const skillContentComponents: Components = {
  ...markdownPFComponents,
  h1: ({ children }: HeadingProps) => (
    <ContentHeading headingLevel="h3" size="lg">
      {children}
    </ContentHeading>
  ),
  h2: ({ children }: HeadingProps) => (
    <ContentHeading headingLevel="h4" size="md">
      {children}
    </ContentHeading>
  ),
  h3: ({ children }: HeadingProps) => (
    <ContentHeading headingLevel="h5" size="md">
      {children}
    </ContentHeading>
  ),
  h4: ({ children }: HeadingProps) => (
    <ContentHeading headingLevel="h6" size="md">
      {children}
    </ContentHeading>
  ),
  h5: ({ children }: HeadingProps) => (
    <ContentHeading headingLevel="h6" size="md">
      {children}
    </ContentHeading>
  ),
  h6: ({ children }: HeadingProps) => (
    <ContentHeading headingLevel="h6" size="md">
      {children}
    </ContentHeading>
  ),
};

/** A Git repository opens in a new tab only when it is a web URL. */
const isWebUrl = (value: string) => /^https?:\/\//i.test(value);

const SkillDetail: React.FC = () => {
  const { t } = useTranslation();
  const { skillId = "" } = useParams<"skillId">();
  const navigate = useNavigate();
  const skillDeleteBlockedReason = useSkillDeleteBlockedReason();
  const skillReadOnlyReason = useSkillReadOnlyReason();
  const canManageSkills = useHasSomeScopes(agenticSkillsWriteScopes);
  // The test modal adds this skill to the run; a Hub that cannot add skills
  // to a test run would run the agent without it.
  const canTestWithSkill =
    useHasSomeScopes(agenticAgentRunsCreateScopes) &&
    capabilities.agentTestRunAddedSkills;

  const { skill, isLoading, fetchError, isNotFound, refetch } =
    useFetchSkillById(skillId);
  const { archetypes, isFetching: isLoadingArchetypes } = useFetchArchetypes();
  const {
    agents,
    isLoading: isLoadingAgents,
    fetchError: agentsError,
  } = useFetchAgents();
  const {
    skillCollections,
    isLoading: isLoadingCollections,
    fetchError: collectionsError,
  } = useFetchSkillCollections();
  const {
    skillPlans,
    isLoading: isLoadingPlans,
    fetchError: plansError,
  } = useFetchSkillPlans(capabilities.skillPlans ? skillId : undefined);
  // Agents the Agents list leaves out block a delete too.
  const { agentSkillUses } = useFetchAgentSkillUses();

  const [activeTab, setActiveTab] = useUrlTab<SkillDetailTab>(
    SKILL_DETAIL_TABS,
    "details"
  );
  const [editModal, setEditModal, editFormKey] = useFormModalState<"edit">();
  const [isTestOpen, setIsTestOpen] = React.useState(false);

  const { requestDelete, deleteDialog } = useDeleteWithConfirm<Skill>({
    useDeleteMutation: useDeleteSkillMutation,
    title: t("agentic.skill.deleteTitle"),
    message: (item) =>
      t("agentic.skill.deleteDescription", { name: item.name }),
    deletedMessage: t("agentic.skill.deleted"),
    onDeleted: () => navigate(DevPaths.skills),
  });

  const collectionsContainingSkill = React.useMemo(
    () =>
      [
        ...getCollectionsContainingSkill({ id: skillId }, skillCollections),
      ].sort((a, b) => a.name.localeCompare(b.name)),
    [skillCollections, skillId]
  );

  const { breadcrumbs, linkCrumbs: childLinkCrumbs } = useBreadcrumbs(
    skill?.name ?? t("agentic.entity.skill"),
    [{ title: t("sidebar.skills"), path: DevPaths.skills }]
  );

  if (skill == null) {
    if (isLoading) {
      return <EntityDetailLoading breadcrumbs={breadcrumbs} />;
    }
    return (
      <EntityDetailUnavailable
        breadcrumbs={breadcrumbs}
        isNotFound={isNotFound || fetchError == null}
        notFoundTitle={t("agentic.skill.notFoundTitle")}
        notFoundBody={t("agentic.skill.notFoundBody")}
        backLabel={t("agentic.skill.backToSkills")}
        backPath={DevPaths.skills}
        error={fetchError}
        onRetry={() => void refetch()}
      />
    );
  }

  const knownCollections =
    isLoadingCollections || collectionsError != null
      ? undefined
      : skillCollections;
  const deleteBlockedReason = skillDeleteBlockedReason(
    skill,
    knownCollections,
    agentSkillUses
  );
  const managedReason = skillReadOnlyReason(skill, knownCollections);
  const panelId = (tab: SkillDetailTab) => tabPanelId(TAB_PREFIX, tab);

  return (
    <>
      <PageSection hasBodyWrapper={false}>
        <PageHeader
          title={skill.name}
          description={
            skill.description ? (
              <Content component="p">{skill.description}</Content>
            ) : undefined
          }
          breadcrumbs={breadcrumbs}
          btnActions={
            <EntityDetailActions
              onEdit={canManageSkills ? () => setEditModal("edit") : undefined}
              items={
                canTestWithSkill
                  ? [
                      {
                        key: "test",
                        label: t("agentic.skillDetail.testWithAgent"),
                        onClick: () => setIsTestOpen(true),
                      },
                    ]
                  : []
              }
              onDelete={
                canManageSkills ? () => requestDelete(skill) : undefined
              }
              managedReason={managedReason}
              deleteDisabledReason={deleteBlockedReason}
            />
          }
        />
      </PageSection>

      <PageSection hasBodyWrapper={false} type="tabs">
        <Tabs
          activeKey={activeTab}
          onSelect={(_e, key) => setActiveTab(key)}
          tabListAriaLabel={t("agentic.skillDetail.tabsLabel")}
        >
          <Tab
            eventKey="details"
            id={panelId("details")}
            tabContentId={panelId("details")}
            title={
              <TabTitleText>{t("agentic.skillDetail.tabDetails")}</TabTitleText>
            }
          />
          <Tab
            eventKey="usage"
            id={panelId("usage")}
            tabContentId={panelId("usage")}
            title={
              <TabTitleText>{t("agentic.skillDetail.tabUsage")}</TabTitleText>
            }
          />
        </Tabs>
      </PageSection>

      <DetailTabPanel
        prefix={TAB_PREFIX}
        eventKey="details"
        activeKey={activeTab}
      >
        <PageSection hasBodyWrapper={false}>
          <DetailSections>
            {skill.readiness?.ready === false && (
              <FlexItem>
                <NotReadyAlert
                  title={t("agentic.skill.notReadyTitle")}
                  body={t("agentic.skill.notReadyBody")}
                  message={skill.readiness.message}
                />
              </FlexItem>
            )}
            <FlexItem>
              <SkillFacts
                skill={skill}
                collections={knownCollections}
                isLoadingCollections={isLoadingCollections}
              />
            </FlexItem>
            {skill.sourceType === "inline" && skill.content && (
              <FlexItem>
                <DetailSection
                  title={t("agentic.skill.content")}
                  description={t("agentic.skillDetail.contentDescription")}
                >
                  <Panel variant="bordered">
                    <PanelMain>
                      <PanelMainBody>
                        <Content>
                          {/* The frontmatter's name and description are
                              for agents; the page shows the instructions. */}
                          <ReactMarkdown components={skillContentComponents}>
                            {skillBody(skill.content)}
                          </ReactMarkdown>
                        </Content>
                      </PanelMainBody>
                    </PanelMain>
                  </Panel>
                </DetailSection>
              </FlexItem>
            )}
          </DetailSections>
        </PageSection>
      </DetailTabPanel>

      <DetailTabPanel
        prefix={TAB_PREFIX}
        eventKey="usage"
        activeKey={activeTab}
      >
        <PageSection hasBodyWrapper={false}>
          <SkillUsageTab
            skill={skill}
            archetypes={archetypes}
            isLoadingArchetypes={isLoadingArchetypes}
            collections={knownCollections && collectionsContainingSkill}
            isLoadingCollections={isLoadingCollections}
            isCollectionsError={collectionsError != null}
            agents={isLoadingAgents || agentsError != null ? undefined : agents}
            isLoadingAgents={isLoadingAgents}
            plans={skillPlans}
            isLoadingPlans={isLoadingPlans}
            plansError={plansError}
            linkTo={(pathname, search) =>
              breadcrumbTo(pathname, search, childLinkCrumbs)
            }
          />
        </PageSection>
      </DetailTabPanel>

      <SkillModal
        isOpen={editModal != null}
        formKey={editFormKey}
        skill={skill}
        onClose={() => setEditModal(null)}
      />

      <AgentTestModal
        target={isTestOpen ? { skill } : null}
        onClose={() => setIsTestOpen(false)}
      />

      {deleteDialog}
    </>
  );
};

/**
 * The Usage tab of this page, as a link that keeps the rest of the query and
 * the breadcrumb trail in history state.
 */
const useUsageTabLink = () => {
  const { pathname, search, state } = useLocation();
  const params = new URLSearchParams(search);
  params.set("tab", "usage");
  return { to: { pathname, search: `?${params}` }, state };
};

/**
 * The Details tab facts: source, how agents use it, where it loads from,
 * usage, dates.
 */
const SkillFacts: React.FC<{
  skill: Skill;
  /** Undefined while unknown: the usage then leaves collections out. */
  collections: SkillCollection[] | undefined;
  isLoadingCollections: boolean;
}> = ({ skill, collections, isLoadingCollections }) => {
  const { t } = useTranslation();
  const usageTab = useUsageTabLink();
  const monospace = (value: string) => (
    <span className={textStyles.fontFamilyMonospace}>{value}</span>
  );

  // The skill's directory in its repository or image; none at the root.
  const pathFact: [string, React.ReactNode][] =
    skill.repoPath && skill.repoPath !== "/"
      ? [[t("agentic.skill.path"), monospace(skill.repoPath)]]
      : [];

  const facts: [string, React.ReactNode][] = [
    [t("terms.source"), t(`agentic.skill.sourceTypes.${skill.sourceType}`)],
    [
      t("agentic.skill.loadPolicy.label"),
      t(`agentic.skill.loadPolicy.${skill.loadPolicy ?? "skill"}`),
    ],
    ...(skill.sourceType === "git"
      ? ([
          [
            t("agentic.skill.repository"),
            !skill.repoUrl ? (
              <EmptyTextMessage key="repo" message={t("terms.none")} />
            ) : isWebUrl(skill.repoUrl) ? (
              <ExternalLink key="repo" href={skill.repoUrl} isInline>
                {skill.repoUrl}
              </ExternalLink>
            ) : (
              <ClipboardCopy key="repo" isReadOnly variant="inline-compact">
                {skill.repoUrl}
              </ClipboardCopy>
            ),
          ],
          ...(skill.repoBranch
            ? [[t("agentic.skill.branch"), monospace(skill.repoBranch)]]
            : []),
          ...pathFact,
        ] as [string, React.ReactNode][])
      : []),
    ...(skill.sourceType === "oci"
      ? ([
          [
            t("agentic.skill.image"),
            skill.imageRef ? (
              <ClipboardCopy key="image" isReadOnly variant="inline-compact">
                {skill.imageRef}
              </ClipboardCopy>
            ) : (
              <EmptyTextMessage key="image" message={t("terms.none")} />
            ),
          ],
          ...pathFact,
        ] as [string, React.ReactNode][])
      : []),
    [
      t("agentic.skill.usage"),
      <SkillUsageSummary
        key="usage"
        skill={skill}
        collections={collections}
        isLoadingCollections={isLoadingCollections}
        to={usageTab}
      />,
    ],
    ...(skill.createTime
      ? ([
          [
            t("agentic.skillDetail.createdAt"),
            formatDate(new Date(skill.createTime)),
          ],
        ] as [string, React.ReactNode][])
      : []),
    ...(skill.updateTime
      ? ([
          [
            t("agentic.skillDetail.updatedAt"),
            formatDate(new Date(skill.updateTime)),
          ],
        ] as [string, React.ReactNode][])
      : []),
  ];

  return <DetailFacts facts={facts} />;
};

export default SkillDetail;
