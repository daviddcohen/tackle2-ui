import * as React from "react";
import { useTranslation } from "react-i18next";
import {
  Link,
  generatePath,
  useLocation,
  useNavigate,
  useParams,
} from "react-router-dom";
import {
  Content,
  Flex,
  FlexItem,
  Label,
  PageSection,
  Skeleton,
} from "@patternfly/react-core";
import textStyles from "@patternfly/react-styles/css/utilities/Text/text";
import { Table, Tbody, Td, Th, Thead, Tr } from "@patternfly/react-table";

import { DevPaths } from "@app/Paths";
import { Agent, SkillCollection, agentHasNoModel } from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { useHasSomeScopes } from "@app/auth";
import { EmptyTextMessage } from "@app/components/EmptyTextMessage";
import { PageHeader } from "@app/components/PageHeader";
import { ConditionalTableBody } from "@app/components/TableControls";
import {
  EntityDetailActions,
  EntityDetailLoading,
  EntityDetailUnavailable,
} from "@app/components/entity-detail/entity-detail";
import { breadcrumbTo, useBreadcrumbs } from "@app/hooks/useBreadcrumbs";
import { useFormModalState } from "@app/hooks/useFormModalState";
import { useDeleteWithConfirm } from "@app/pages/agentic/components/use-delete-with-confirm";
import {
  useDeleteSkillCollectionMutation,
  useFetchAgents,
  useFetchModels,
  useFetchSkillCollectionById,
  useFetchSkills,
} from "@app/queries/agentic";
import { agenticSkillCollectionsWriteScopes } from "@app/scopes";

import {
  DetailSection,
  DetailSections,
  SectionEmpty,
} from "../../components/detail-section";
import { SkillCollectionModal } from "../components/skill-collection-form";
import {
  USED_BY_AGENTS_ID,
  getAgentsUsingCollection,
  useCollectionDeleteBlockedReason,
} from "../skill-usage";

/** The Skill collections tab of the Skills page: the list a collection lives on. */
const COLLECTIONS_LIST_PATH = `${DevPaths.skills}?tab=collections`;

const SkillCollectionDetail: React.FC = () => {
  const { t } = useTranslation();
  const { collectionId = "" } = useParams<"collectionId">();
  const navigate = useNavigate();
  const { hash } = useLocation();
  const collectionDeleteBlockedReason = useCollectionDeleteBlockedReason();
  const canManageCollections = useHasSomeScopes(
    agenticSkillCollectionsWriteScopes
  );

  const { skillCollection, isLoading, fetchError, isNotFound, refetch } =
    useFetchSkillCollectionById(collectionId);
  const {
    agents,
    isLoading: isLoadingAgents,
    fetchError: agentsError,
  } = useFetchAgents();
  const {
    skills,
    isLoading: isLoadingSkills,
    fetchError: skillsError,
  } = useFetchSkills();
  const { models } = useFetchModels();

  const [editModal, setEditModal, editFormKey] = useFormModalState<"edit">();
  const { requestDelete, deleteDialog } = useDeleteWithConfirm<SkillCollection>(
    {
      useDeleteMutation: useDeleteSkillCollectionMutation,
      title: t("agentic.skillCollection.deleteTitle"),
      message: (item) =>
        t("agentic.skillCollection.deleteDescription", { name: item.name }),
      deletedMessage: t("agentic.skillCollection.deleted"),
      onDeleted: () => navigate(COLLECTIONS_LIST_PATH),
    }
  );

  // Agents and the delete blocker wait for the agents query.
  const knownAgents =
    isLoadingAgents || agentsError != null ? undefined : agents;
  const agentsUsingCollection = React.useMemo(
    () =>
      [...getAgentsUsingCollection(collectionId, agents)].sort((a, b) =>
        a.name.localeCompare(b.name)
      ),
    [agents, collectionId]
  );
  const skillById = React.useMemo(
    () => new Map(skills.map((skill) => [skill.id, skill])),
    [skills]
  );
  const providerOf = (agent: Agent) =>
    models.find((gateway) => gateway.id === agent.model.id)?.provider.name;

  const { breadcrumbs, linkCrumbs } = useBreadcrumbs(
    skillCollection?.name ?? t("agentic.entity.skillCollection"),
    [{ title: t("sidebar.skills"), path: COLLECTIONS_LIST_PATH }]
  );

  // The Agents count on the list links to this section (`#used-by-agents`).
  const isAgentsSectionReady = skillCollection != null && !isLoadingAgents;
  React.useEffect(() => {
    if (hash === `#${USED_BY_AGENTS_ID}` && isAgentsSectionReady) {
      document
        .getElementById(USED_BY_AGENTS_ID)
        ?.scrollIntoView({ block: "start" });
    }
  }, [hash, isAgentsSectionReady]);

  if (skillCollection == null) {
    if (isLoading) {
      return <EntityDetailLoading breadcrumbs={breadcrumbs} />;
    }
    return (
      <EntityDetailUnavailable
        breadcrumbs={breadcrumbs}
        isNotFound={isNotFound || fetchError == null}
        notFoundTitle={t("agentic.skillCollection.notFoundTitle")}
        notFoundBody={t("agentic.skillCollection.notFoundBody")}
        backLabel={t("agentic.skill.backToSkills")}
        backPath={COLLECTIONS_LIST_PATH}
        error={fetchError}
        onRetry={() => void refetch()}
      />
    );
  }

  const childLink = (path: string) => breadcrumbTo(path, "", linkCrumbs);

  const memberCount = skillCollection.skills.length;
  // Same order as the Skills list (by name).
  const sortedMembers = [...skillCollection.skills].sort((a, b) =>
    a.name.localeCompare(b.name)
  );
  const agentCount = agentsUsingCollection.length;
  const managedReason = skillCollection.operatorManaged
    ? t("agentic.common.managedByKonveyor")
    : undefined;

  const skillCell = (render: () => React.ReactNode) => {
    if (isLoadingSkills) {
      return <Skeleton screenreaderText={t("terms.loading")} />;
    }
    if (skillsError != null) {
      return <EmptyTextMessage message={t("agentic.common.unavailable")} />;
    }
    return render();
  };

  return (
    <>
      <PageSection hasBodyWrapper={false}>
        <PageHeader
          title={skillCollection.name}
          description={
            // Shown only where the server stores descriptions.
            capabilities.entityDescriptions && skillCollection.description ? (
              <Content component="p">{skillCollection.description}</Content>
            ) : undefined
          }
          breadcrumbs={breadcrumbs}
          btnActions={
            canManageCollections && (
              <EntityDetailActions
                onEdit={() => setEditModal("edit")}
                onDelete={() => requestDelete(skillCollection)}
                managedReason={managedReason}
                deleteDisabledReason={collectionDeleteBlockedReason(
                  skillCollection.id,
                  knownAgents
                )}
              />
            )
          }
        />
      </PageSection>

      <PageSection hasBodyWrapper={false}>
        <DetailSections>
          <FlexItem>
            <DetailSection
              title={
                memberCount > 0
                  ? t("agentic.skillCollectionDetail.skillsTitle", {
                      count: memberCount,
                    })
                  : t("agentic.skillCollection.members")
              }
            >
              {memberCount === 0 ? (
                <SectionEmpty>
                  {t("agentic.skillCollectionDetail.noSkills")}
                </SectionEmpty>
              ) : (
                <Table
                  aria-label={t("agentic.skillCollection.members")}
                  variant="compact"
                >
                  <Thead>
                    <Tr>
                      <Th width={30}>{t("agentic.entity.skill")}</Th>
                      <Th>{t("terms.description")}</Th>
                      <Th modifier="fitContent">{t("terms.source")}</Th>
                    </Tr>
                  </Thead>
                  <Tbody>
                    {sortedMembers.map((member) => {
                      const skill = skillById.get(member.id);
                      return (
                        <Tr key={member.id}>
                          <Td dataLabel={t("agentic.entity.skill")}>
                            <Flex
                              spaceItems={{ default: "spaceItemsSm" }}
                              alignItems={{ default: "alignItemsCenter" }}
                            >
                              <FlexItem>
                                <Link
                                  {...childLink(
                                    generatePath(DevPaths.skillDetails, {
                                      skillId: String(member.id),
                                    })
                                  )}
                                >
                                  {member.name}
                                </Link>
                              </FlexItem>
                              {skill?.loadPolicy === "rule" && (
                                <FlexItem>
                                  <Label variant="outline" isCompact>
                                    {t("agentic.skill.loadPolicy.rule")}
                                  </Label>
                                </FlexItem>
                              )}
                            </Flex>
                          </Td>
                          <Td
                            dataLabel={t("terms.description")}
                            modifier="truncate"
                            tooltip={skill?.description || undefined}
                          >
                            {skillCell(() => skill?.description)}
                          </Td>
                          <Td dataLabel={t("terms.source")} modifier="nowrap">
                            {skillCell(() =>
                              skill ? (
                                t(
                                  `agentic.skill.sourceTypes.${skill.sourceType}`
                                )
                              ) : (
                                <EmptyTextMessage
                                  message={t("agentic.common.unavailable")}
                                />
                              )
                            )}
                          </Td>
                        </Tr>
                      );
                    })}
                  </Tbody>
                </Table>
              )}
            </DetailSection>
          </FlexItem>

          <FlexItem>
            <DetailSection
              id={USED_BY_AGENTS_ID}
              title={
                knownAgents != null && agentCount > 0
                  ? t("agentic.skillCollectionDetail.usedByAgentsTitle", {
                      count: agentCount,
                    })
                  : t("agentic.skillCollectionDetail.usedByAgents")
              }
              description={
                capabilities.skillExclusions
                  ? t("agentic.skillCollectionDetail.usedByAgentsDescription")
                  : t(
                      "agentic.skillCollectionDetail.usedByAgentsDescriptionNoExclusions"
                    )
              }
            >
              {knownAgents != null && agentCount === 0 ? (
                <SectionEmpty>
                  {t("agentic.skillCollectionDetail.noAgents")}
                </SectionEmpty>
              ) : (
                <Table
                  aria-label={t("agentic.skillCollectionDetail.usedByAgents")}
                  variant="compact"
                >
                  <Thead>
                    <Tr>
                      <Th width={30}>{t("agentic.entity.agent")}</Th>
                      <Th>{t("agentic.skillCollectionDetail.model")}</Th>
                    </Tr>
                  </Thead>
                  <ConditionalTableBody
                    isLoading={isLoadingAgents}
                    isError={agentsError != null}
                    numRenderedColumns={2}
                  >
                    <Tbody>
                      {agentsUsingCollection.map((agent) => {
                        const provider = providerOf(agent);
                        return (
                          <Tr key={agent.id}>
                            <Td dataLabel={t("agentic.entity.agent")}>
                              <Link
                                {...childLink(
                                  generatePath(DevPaths.agentDetails, {
                                    agentId: String(agent.id),
                                  })
                                )}
                              >
                                {agent.name}
                              </Link>
                            </Td>
                            <Td
                              dataLabel={t(
                                "agentic.skillCollectionDetail.model"
                              )}
                            >
                              <div>
                                {agentHasNoModel(agent) ? (
                                  <EmptyTextMessage message={t("terms.none")} />
                                ) : (
                                  agent.model.name
                                )}
                              </div>
                              {provider && (
                                <Content
                                  component="small"
                                  className={textStyles.textColorSubtle}
                                >
                                  {provider}
                                </Content>
                              )}
                            </Td>
                          </Tr>
                        );
                      })}
                    </Tbody>
                  </ConditionalTableBody>
                </Table>
              )}
            </DetailSection>
          </FlexItem>
        </DetailSections>
      </PageSection>

      <SkillCollectionModal
        isOpen={editModal != null}
        formKey={editFormKey}
        collection={skillCollection}
        onClose={() => setEditModal(null)}
      />

      {deleteDialog}
    </>
  );
};

export default SkillCollectionDetail;
