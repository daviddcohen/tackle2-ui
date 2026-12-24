import * as React from "react";
import { useTranslation } from "react-i18next";
import {
  Link,
  generatePath,
  useLocation,
  useNavigate,
  useParams,
} from "react-router";
import {
  Alert,
  Content,
  Flex,
  FlexItem,
  Label,
  PageSection,
  Skeleton,
} from "@patternfly/react-core";
import { Table, Tbody, Td, Th, Thead, Tr } from "@patternfly/react-table";

import { DevPaths } from "@app/Paths";
import { SkillCollection } from "@app/agentic";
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
import { useFormModalState } from "@app/hooks/useFormModalState";
import { NotReadyAlert } from "@app/pages/agentic/components/not-ready-alert";
import { useDeleteWithConfirm } from "@app/pages/agentic/components/use-delete-with-confirm";
import {
  useDeleteSkillCollectionMutation,
  useFetchAgentUses,
  useFetchModels,
  useFetchSkillCollectionById,
  useFetchSkillCollections,
  useFetchSkills,
} from "@app/queries/agentic";
import { agenticSkillCollectionsWriteScopes } from "@app/scopes";

import { AgentModel } from "../../agents/components/agent-model";
import {
  DetailFacts,
  DetailSection,
  DetailSections,
} from "../../components/detail-section";
import { SkillCollectionModal } from "../components/skill-collection-form";
import {
  USED_BY_AGENTS_ID,
  collectionDeleteBlockedReason,
  collectionDeleteMessage,
  getAgentsUsingCollection,
} from "../skill-usage";

const COLLECTIONS_LIST_PATH = `${DevPaths.skills}?tab=collections`;

const SkillCollectionDetail: React.FC = () => {
  const { t } = useTranslation();
  const { collectionId = "" } = useParams<"collectionId">();
  const navigate = useNavigate();
  const { hash } = useLocation();
  const canManageCollections = useHasSomeScopes(
    agenticSkillCollectionsWriteScopes
  );

  const {
    skillCollection: lastCollection,
    isLoading,
    fetchError,
    isNotFound,
    refetch,
  } = useFetchSkillCollectionById(collectionId);
  const {
    skills,
    isLoading: isLoadingSkills,
    fetchError: skillsError,
    refetch: refetchSkills,
  } = useFetchSkills();
  const {
    models,
    isLoading: isLoadingModels,
    fetchError: modelsError,
  } = useFetchModels();
  const isModelsUnavailable = modelsError != null && models.length === 0;

  const [editModal, setEditModal, editFormKey] = useFormModalState<"edit">();
  const { requestDelete, deleteDialog, isDeleting } =
    useDeleteWithConfirm<SkillCollection>({
      useDeleteMutation: useDeleteSkillCollectionMutation,
      title: t("agentic.skillCollection.deleteTitle"),
      message: (item) => collectionDeleteMessage(t, item),
      deletedMessage: t("agentic.skillCollection.deleted"),
      onDeleted: () => navigate(COLLECTIONS_LIST_PATH),
    });

  const {
    agentUses,
    isLoading: isLoadingAgents,
    fetchError: agentsError,
  } = useFetchAgentUses();
  const {
    skillCollections,
    isLoading: isLoadingCollections,
    fetchError: collectionsError,
  } = useFetchSkillCollections();
  const knownCollections =
    isLoadingCollections || collectionsError != null
      ? undefined
      : skillCollections;
  const agentsUsingCollection = React.useMemo(
    () => getAgentsUsingCollection(collectionId, agentUses ?? []),
    [agentUses, collectionId]
  );
  const skillById = React.useMemo(
    () => new Map(skills.map((skill) => [skill.id, skill])),
    [skills]
  );

  // The collection was deleted since. An open form stays, with what was typed.
  const skillCollection =
    isNotFound && editModal == null && !isDeleting ? undefined : lastCollection;
  const breadcrumbs = [
    { title: t("sidebar.skills"), path: COLLECTIONS_LIST_PATH },
    { title: skillCollection?.name ?? t("terms.skillCollection") },
  ];

  // The Agents count on the list links to this section (`#used-by-agents`).
  const isAgentsSectionReady = skillCollection != null && !isLoadingAgents;
  React.useEffect(() => {
    if (hash === `#${USED_BY_AGENTS_ID}` && isAgentsSectionReady) {
      document
        .getElementById(USED_BY_AGENTS_ID)
        ?.scrollIntoView({ block: "start" });
    }
  }, [hash, isAgentsSectionReady]);

  // The controller makes the skills of an image some time after the save.
  const isImageRead =
    lastCollection?.image != null && lastCollection.readiness != null;
  React.useEffect(() => {
    if (isImageRead) void refetchSkills();
  }, [isImageRead, refetchSkills]);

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

  const sourceEntries = skillCollection.sourceEntries ?? [];
  const memberCount = skillCollection.skills.length + sourceEntries.length;
  const sortedMembers = [...skillCollection.skills].sort((a, b) =>
    a.name.localeCompare(b.name)
  );
  const sortedEntries = [...sourceEntries].sort((a, b) =>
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
                  t,
                  skillCollection,
                  agentUses,
                  knownCollections
                )}
              />
            )
          }
        />
      </PageSection>

      <PageSection hasBodyWrapper={false}>
        <DetailSections>
          {skillCollection.isEnumerating && (
            <FlexItem>
              <Alert
                isInline
                variant="info"
                component="h2"
                title={t("agentic.skillCollection.enumeratingTitle")}
              />
            </FlexItem>
          )}
          {skillCollection.readiness?.ready === false && (
            <FlexItem>
              <NotReadyAlert
                title={t("agentic.skillCollection.notReadyTitle")}
                message={skillCollection.readiness.message}
              />
            </FlexItem>
          )}
          {skillCollection.image != null && (
            <FlexItem>
              <DetailFacts
                facts={[[t("agentic.skill.image"), skillCollection.image]]}
              />
            </FlexItem>
          )}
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
                <EmptyTextMessage message={t("terms.none")} />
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
                                  to={generatePath(DevPaths.skillDetails, {
                                    skillId: String(member.id),
                                  })}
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
                    {sortedEntries.map((entry) => (
                      // An entry that names a repository or image has no page.
                      <Tr key={`entry-${entry.name}`}>
                        <Td dataLabel={t("agentic.entity.skill")}>
                          {entry.name}
                        </Td>
                        <Td
                          dataLabel={t("terms.description")}
                          modifier="truncate"
                          tooltip={entry.location}
                        >
                          {entry.location}
                        </Td>
                        <Td dataLabel={t("terms.source")} modifier="nowrap">
                          {t(`agentic.skill.sourceTypes.${entry.sourceType}`)}
                        </Td>
                      </Tr>
                    ))}
                  </Tbody>
                </Table>
              )}
            </DetailSection>
          </FlexItem>

          <FlexItem>
            <DetailSection
              id={USED_BY_AGENTS_ID}
              title={
                agentCount > 0
                  ? t("agentic.skillCollectionDetail.usedByAgentsTitle", {
                      count: agentCount,
                    })
                  : t("agentic.skillCollectionDetail.usedByAgents")
              }
            >
              {agentUses != null && agentCount === 0 ? (
                <EmptyTextMessage message={t("terms.none")} />
              ) : (
                <Table
                  aria-label={t("agentic.skillCollectionDetail.usedByAgents")}
                  variant="compact"
                >
                  <Thead>
                    <Tr>
                      <Th width={30}>{t("terms.agent")}</Th>
                      <Th>{t("terms.model")}</Th>
                    </Tr>
                  </Thead>
                  <ConditionalTableBody
                    isLoading={isLoadingAgents}
                    isError={agentsError != null}
                    numRenderedColumns={2}
                  >
                    <Tbody>
                      {agentsUsingCollection.map((agent) => {
                        const modelId = agent.modelIds[0] ?? "";
                        const gateway = models.find(({ id }) => id === modelId);
                        return (
                          <Tr key={agent.id}>
                            <Td dataLabel={t("terms.agent")}>
                              {agent.isListed ? (
                                <Link
                                  to={generatePath(DevPaths.agentDetails, {
                                    agentId: String(agent.id),
                                  })}
                                >
                                  {agent.name}
                                </Link>
                              ) : (
                                agent.name
                              )}
                            </Td>
                            <Td dataLabel={t("terms.model")}>
                              {isLoadingModels ? (
                                <Skeleton
                                  screenreaderText={t("terms.loading")}
                                />
                              ) : (
                                <AgentModel
                                  model={
                                    gateway ?? { id: modelId, name: modelId }
                                  }
                                  gateway={gateway}
                                  isGatewayUnavailable={isModelsUnavailable}
                                />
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
