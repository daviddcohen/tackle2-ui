import * as React from "react";
import { useTranslation } from "react-i18next";
import ReactMarkdown, { Components } from "react-markdown";
import { useNavigate, useParams } from "react-router";
import {
  ClipboardCopy,
  Content,
  FlexItem,
  PageSection,
  Panel,
  PanelMain,
  PanelMainBody,
  Title,
  TitleProps,
} from "@patternfly/react-core";
import textStyles from "@patternfly/react-styles/css/utilities/Text/text";

import { DevPaths } from "@app/Paths";
import { Skill } from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { useHasSomeScopes } from "@app/auth";
import { EmptyTextMessage } from "@app/components/EmptyTextMessage";
import { ExternalLink } from "@app/components/ExternalLink";
import { PageHeader } from "@app/components/PageHeader";
import {
  DetailTabPanel,
  DetailTabs,
  EntityDetailActions,
  EntityDetailLoading,
  EntityDetailUnavailable,
} from "@app/components/entity-detail/entity-detail";
import { markdownPFComponents } from "@app/components/markdownPFComponents";
import { useFormModalState } from "@app/hooks/useFormModalState";
import { useUrlTab } from "@app/hooks/useUrlTab";
import { useDeleteWithConfirm } from "@app/pages/agentic/components/use-delete-with-confirm";
import {
  useDeleteSkillMutation,
  useFetchAgentUses,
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
import { formatDate, isWebUrl } from "@app/utils/utils";

import { AgentTestModal } from "../../agents/components/agent-test-modal";
import {
  DetailFacts,
  DetailFactsProps,
  DetailSection,
  DetailSections,
} from "../../components/detail-section";
import { NotReadyAlert } from "../../components/not-ready-alert";
import { SkillModal } from "../components/skill-modal";
import { skillDeleteBlockedReason, skillReadOnlyReason } from "../skill-usage";
import {
  SkillUsageSummary,
  SkillUsageSummaryProps,
} from "../skill-usage-summary";

import { SkillUsageTab } from "./skill-usage-tab";

const SKILL_DETAIL_TABS = ["details", "usage"] as const;
type SkillDetailTab = (typeof SKILL_DETAIL_TABS)[number];
const TAB_PREFIX = "skill-detail";

const heading = (
  headingLevel: TitleProps["headingLevel"],
  size: TitleProps["size"]
) =>
  function ContentHeading({ children }: { children?: React.ReactNode }) {
    return (
      <Title headingLevel={headingLevel} size={size}>
        {children}
      </Title>
    );
  };

const skillContentComponents: Components = {
  ...markdownPFComponents,
  // Loading an image would call an address the skill's author chose.
  img: ({ alt, src }) => <>{alt || src}</>,
  // The skill's own headings sit below the page's "Content" heading (h2).
  h1: heading("h3", "lg"),
  h2: heading("h4", "md"),
  h3: heading("h5", "md"),
  h4: heading("h6", "md"),
  h5: heading("h6", "md"),
  h6: heading("h6", "md"),
};

const SkillDetail: React.FC = () => {
  const { t } = useTranslation();
  const { skillId = "" } = useParams<"skillId">();
  const navigate = useNavigate();
  const canManageSkills = useHasSomeScopes(agenticSkillsWriteScopes);
  const canTestWithSkill =
    useHasSomeScopes(agenticAgentRunsCreateScopes) &&
    capabilities.agentTestRunAddedSkills;

  const {
    skill: lastSkill,
    isLoading,
    fetchError,
    isNotFound,
    refetch,
  } = useFetchSkillById(skillId);
  // Read once, not polled: the Usage tab only looks up names and applications.
  const archetypesQuery = useFetchArchetypes(
    false,
    capabilities.hubScopeSkills
  );
  const collectionsQuery = useFetchSkillCollections();
  const plansQuery = useFetchSkillPlans(skillId);
  const agentUsesQuery = useFetchAgentUses();

  const [activeTab, setActiveTab] = useUrlTab<SkillDetailTab>(
    SKILL_DETAIL_TABS,
    "details"
  );
  const [editModal, setEditModal, editFormKey] = useFormModalState<"edit">();
  const [isTestOpen, setIsTestOpen] = React.useState(false);

  const { requestDelete, deleteDialog, isDeleting } =
    useDeleteWithConfirm<Skill>({
      useDeleteMutation: useDeleteSkillMutation,
      title: t("agentic.skill.deleteTitle"),
      message: (item) =>
        t("agentic.skill.deleteDescription", { name: item.name }),
      deletedMessage: t("agentic.skill.deleted"),
      onDeleted: () => navigate(DevPaths.skills),
    });

  const knownCollections =
    collectionsQuery.isLoading || collectionsQuery.fetchError != null
      ? undefined
      : collectionsQuery.skillCollections;

  // The skill was deleted since. An open form stays, with what was typed.
  const skill =
    isNotFound && editModal == null && !isTestOpen && !isDeleting
      ? undefined
      : lastSkill;
  const breadcrumbs = [
    { title: t("sidebar.skills"), path: DevPaths.skills },
    { title: skill?.name ?? t("agentic.entity.skill") },
  ];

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

  const deleteBlockedReason = skillDeleteBlockedReason(
    t,
    skill,
    knownCollections,
    agentUsesQuery.agentUses
  );
  const managedReason = skillReadOnlyReason(t, skill, knownCollections);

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
              items={[
                ...(canTestWithSkill
                  ? [
                      {
                        key: "test",
                        label: t("agentic.skillDetail.testWithAgent"),
                        onClick: () => setIsTestOpen(true),
                      },
                    ]
                  : []),
              ]}
              onDelete={
                canManageSkills ? () => requestDelete(skill) : undefined
              }
              managedReason={managedReason}
              deleteDisabledReason={deleteBlockedReason}
            />
          }
        />
      </PageSection>

      <DetailTabs
        prefix={TAB_PREFIX}
        activeKey={activeTab}
        onSelect={setActiveTab}
        ariaLabel={t("agentic.skillDetail.tabsLabel")}
        tabs={[
          { key: "details", title: t("agentic.skillDetail.tabDetails") },
          { key: "usage", title: t("agentic.skillDetail.tabUsage") },
        ]}
      />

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
                  message={skill.readiness.message}
                />
              </FlexItem>
            )}
            <FlexItem>
              <SkillFacts
                skill={skill}
                collections={knownCollections}
                isLoadingCollections={collectionsQuery.isLoading}
                agentUses={agentUsesQuery.agentUses}
                isLoadingAgentUses={agentUsesQuery.isLoading}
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
            archetypesQuery={archetypesQuery}
            agentUsesQuery={agentUsesQuery}
            collectionsQuery={collectionsQuery}
            plansQuery={plansQuery}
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

const SkillFacts: React.FC<Omit<SkillUsageSummaryProps, "to">> = ({
  skill,
  ...usage
}) => {
  const { t } = useTranslation();
  const monospace = (value: string) => (
    <span className={textStyles.fontFamilyMonospace}>{value}</span>
  );
  const fact = (
    label: string,
    value: React.ReactNode
  ): DetailFactsProps["facts"][number] => [label, value];

  const pathFact =
    skill.repoPath && skill.repoPath !== "/"
      ? [fact(t("agentic.skill.path"), monospace(skill.repoPath))]
      : [];

  const facts = [
    fact(t("terms.source"), t(`agentic.skill.sourceTypes.${skill.sourceType}`)),
    fact(
      t("agentic.skill.loadPolicy.label"),
      t(`agentic.skill.loadPolicy.${skill.loadPolicy ?? "skill"}`, {
        defaultValue: skill.loadPolicy,
      })
    ),
    ...(skill.sourceType === "git"
      ? [
          fact(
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
            )
          ),
          ...(skill.repoBranch
            ? [fact(t("agentic.skill.branch"), monospace(skill.repoBranch))]
            : []),
          ...pathFact,
        ]
      : []),
    ...(skill.sourceType === "oci"
      ? [
          fact(
            t("agentic.skill.image"),
            skill.imageRef ? (
              <ClipboardCopy key="image" isReadOnly variant="inline-compact">
                {skill.imageRef}
              </ClipboardCopy>
            ) : (
              <EmptyTextMessage key="image" message={t("terms.none")} />
            )
          ),
          ...pathFact,
        ]
      : []),
    fact(
      t("agentic.skill.usage"),
      <SkillUsageSummary key="usage" skill={skill} {...usage} to="?tab=usage" />
    ),
    ...(skill.createTime
      ? [
          fact(
            t("agentic.skillDetail.createdAt"),
            formatDate(new Date(skill.createTime))
          ),
        ]
      : []),
    ...(skill.updateTime
      ? [
          fact(
            t("agentic.skillDetail.updatedAt"),
            formatDate(new Date(skill.updateTime))
          ),
        ]
      : []),
  ];

  return <DetailFacts facts={facts} />;
};

export default SkillDetail;
