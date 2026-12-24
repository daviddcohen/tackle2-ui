import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, generatePath } from "react-router";
import {
  Button,
  Content,
  Skeleton,
  Stack,
  StackItem,
} from "@patternfly/react-core";
import spacing from "@patternfly/react-styles/css/utilities/Spacing/spacing";
import textStyles from "@patternfly/react-styles/css/utilities/Text/text";
import { Table, Tbody, Td, Th, Thead, Tr } from "@patternfly/react-table";

import { DevPaths } from "@app/Paths";
import { Skill } from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { Archetype, Ref } from "@app/api/models";
import { SkillOwnerType } from "@app/api/rest/agentic";
import { EmptyTextMessage } from "@app/components/EmptyTextMessage";
import { ConditionalTableBody } from "@app/components/TableControls";
import { AgenticFetchError } from "@app/components/agentic-fetch-error";
import { skillAssociationPath } from "@app/pages/agentic/paths";
import { targetProfileName } from "@app/pages/agentic/plans/components/target-profiles";
import {
  useFetchAgentUses,
  useFetchSkillCollections,
  useFetchSkillPlans,
} from "@app/queries/agentic";
import { useFetchArchetypes } from "@app/queries/archetypes";
import { universalComparator } from "@app/utils/utils";

import {
  DetailFacts,
  DetailSection,
  DetailSections,
  LinkLabelItem,
  LinkLabels,
  MAX_LABELS,
  SectionEmpty,
} from "../../components/detail-section";
import { CollectionAgentsCell } from "../components/collection-agents-cell";
import {
  OWNER_KEYS,
  archetypeMembers,
  getCollectionsContainingSkill,
  servedAssociations,
  servedOwnerTypes,
  skillPlanRows,
  unlistedAgentsWithSkill,
} from "../skill-usage";

import { SkillApplicationsModal } from "./skill-applications-modal";
import { SkillPlansTable } from "./skill-plans-table";
import { SkillUsageModal } from "./skill-usage-modal";

/** The plans the tab shows; more of them open in a dialog. */
const MAX_PLANS = 5;

/** With more applications than this only the first few show. */
const MAX_UNFOLDED_APPLICATIONS = 30;

export interface SkillUsageTabProps {
  skill: Skill;
  // The page starts these reads, so that the tab opens with their results.
  archetypesQuery: ReturnType<typeof useFetchArchetypes>;
  agentUsesQuery: ReturnType<typeof useFetchAgentUses>;
  collectionsQuery: ReturnType<typeof useFetchSkillCollections>;
  plansQuery: ReturnType<typeof useFetchSkillPlans>;
}

export const SkillUsageTab: React.FC<SkillUsageTabProps> = (props) => (
  <DetailSections>
    <AttachedToSection {...props} />
    <InCollectionsSection {...props} />
    <UsedInPlansSection {...props} />
  </DetailSections>
);

const AttachedToSection: React.FC<SkillUsageTabProps> = ({
  skill,
  archetypesQuery: { archetypes, isInitialLoading: isLoadingArchetypes },
  agentUsesQuery: { agentUses, isLoading: isLoadingAgentUses },
}) => {
  const { t } = useTranslation();
  const associations = servedAssociations(skill);
  const unlistedAgents = unlistedAgentsWithSkill(skill.id, agentUses ?? []);
  const count = (associations?.length ?? 0) + unlistedAgents.length;
  const [applicationsDialog, setApplicationsDialog] = React.useState<{
    description: string;
    applications: Ref[];
  } | null>(null);

  const itemsOf = (scope: SkillOwnerType): LinkLabelItem[] => {
    const items: LinkLabelItem[] = (associations ?? [])
      .filter((association) => association.scope === scope)
      .map((association) => {
        const { id, name } = association.resource;
        // A profile's name alone does not tell profiles apart.
        const archetype =
          scope === "targetProfile"
            ? archetypes.find(({ profiles }) =>
                profiles?.some((profile) => profile.id === id)
              )
            : undefined;
        return {
          id,
          name:
            archetype != null
              ? targetProfileName(t, association.resource, archetype)
              : name,
          // A target profile whose archetype is unknown has no page.
          to: skillAssociationPath(association, archetypes),
        };
      });
    // Agents created outside the Hub have no page.
    return [...items, ...(scope === "agent" ? unlistedAgents : [])].sort(
      (a, b) => universalComparator(a.name, b.name)
    );
  };

  /** No agent is known to have the skill, but not every agent was read. */
  const unknownAgents = isLoadingAgentUses ? (
    <Skeleton width="12rem" screenreaderText={t("terms.loading")} />
  ) : (
    <EmptyTextMessage message={t("agentic.common.unavailable")} />
  );

  const valueOf = (scope: SkillOwnerType) => {
    const items = itemsOf(scope);
    if (items.length === 0) {
      if (scope === "agent" && agentUses == null) return unknownAgents;
      return <EmptyTextMessage message={t("terms.none")} />;
    }
    if (scope === "targetProfile" && isLoadingArchetypes) {
      return <Skeleton width="12rem" screenreaderText={t("terms.loading")} />;
    }
    const isCut =
      scope === "application" && items.length > MAX_UNFOLDED_APPLICATIONS;
    return (
      <Stack>
        <StackItem>
          <LinkLabels
            items={isCut ? items.slice(0, MAX_LABELS) : items}
            aria-label={t(`terms.${OWNER_KEYS[scope]}`)}
          />
        </StackItem>
        {isCut && (
          <StackItem className={spacing.mtXs}>
            <Button
              variant="link"
              isInline
              onClick={() =>
                setApplicationsDialog({
                  description: t("agentic.skillDetail.applicationsAttachedTo", {
                    skill: skill.name,
                  }),
                  applications: items.map(({ id, name }) => ({
                    id: Number(id),
                    name,
                  })),
                })
              }
            >
              {t("agentic.skillDetail.viewAll", { count: items.length })}
            </Button>
          </StackItem>
        )}
        {scope === "archetype" && (
          <StackItem className={spacing.mtXs}>
            <ArchetypeApplications
              archetypeIds={items.map(({ id }) => Number(id))}
              archetypes={archetypes}
              isLoading={isLoadingArchetypes}
              onView={(applications) =>
                setApplicationsDialog({
                  description: t(
                    "agentic.skillDetail.applicationsInArchetypesOf",
                    {
                      skill: skill.name,
                    }
                  ),
                  applications,
                })
              }
            />
          </StackItem>
        )}
      </Stack>
    );
  };

  return (
    <DetailSection
      headingId="skill-attached-to-heading"
      title={
        count > 0
          ? t("agentic.skillDetail.attachedToTitle", { count })
          : t("agentic.skillDetail.attachedTo")
      }
      description={
        capabilities.hubScopeSkills
          ? t("agentic.skillDetail.attachedToDescription")
          : undefined
      }
    >
      {associations == null ? (
        <EmptyTextMessage message={t("agentic.common.unavailable")} />
      ) : count === 0 && agentUses == null ? (
        unknownAgents
      ) : count === 0 ? (
        <SectionEmpty>
          {capabilities.hubScopeSkills
            ? t("agentic.skillDetail.notAttached")
            : t("agentic.skillDetail.notAttachedToAgent")}
        </SectionEmpty>
      ) : (
        <DetailFacts
          facts={servedOwnerTypes()
            .filter((type) => type !== "skillCollection")
            .map((scope) => [t(`terms.${OWNER_KEYS[scope]}`), valueOf(scope)])}
        />
      )}
      {applicationsDialog != null && (
        <SkillApplicationsModal
          {...applicationsDialog}
          archetypes={archetypes}
          onClose={() => setApplicationsDialog(null)}
        />
      )}
    </DetailSection>
  );
};

const ArchetypeApplications: React.FC<{
  archetypeIds: number[];
  archetypes: Archetype[];
  isLoading: boolean;
  onView: (applications: Ref[]) => void;
}> = ({ archetypeIds, archetypes, isLoading, onView }) => {
  const { t } = useTranslation();
  if (isLoading) {
    return <Skeleton width="12rem" screenreaderText={t("terms.loading")} />;
  }
  // The archetypes could not be read: the count is unknown, not none.
  if (!archetypes.some(({ id }) => archetypeIds.includes(id))) return null;
  const applications = archetypeMembers(archetypeIds, archetypes);
  if (applications.length === 0) {
    return (
      <Content component="p" className={textStyles.textColorSubtle}>
        {t("message.archetypeNoApplications")}
      </Content>
    );
  }
  return (
    <Button variant="link" isInline onClick={() => onView(applications)}>
      {archetypeIds.length === 1
        ? t("agentic.skillDetail.applicationsInArchetype", {
            count: applications.length,
          })
        : t("agentic.skillDetail.applicationsInArchetypes", {
            count: applications.length,
          })}
    </Button>
  );
};

const InCollectionsSection: React.FC<SkillUsageTabProps> = ({
  skill,
  collectionsQuery: { skillCollections, isLoading, fetchError, refetch },
  agentUsesQuery,
}) => {
  const { t } = useTranslation();
  const isKnown = !isLoading && fetchError == null;
  const collections = isKnown
    ? getCollectionsContainingSkill(skill, skillCollections).sort((a, b) =>
        universalComparator(a.name, b.name)
      )
    : [];
  const count = collections.length;

  return (
    <DetailSection
      title={
        count > 0
          ? t("agentic.skillDetail.inCollectionsTitle", { count })
          : t("agentic.skillDetail.inCollections")
      }
      description={
        count > 0
          ? t("agentic.skillDetail.inCollectionsDescription")
          : undefined
      }
    >
      {isKnown && count === 0 ? (
        <SectionEmpty>
          {t("agentic.skillDetail.notInAnyCollection")}
        </SectionEmpty>
      ) : (
        <Table
          aria-label={t("agentic.skillDetail.inCollections")}
          variant="compact"
        >
          <Thead>
            <Tr>
              <Th width={30}>{t("terms.skillCollection")}</Th>
              <Th>{t("terms.agents")}</Th>
            </Tr>
          </Thead>
          <ConditionalTableBody
            isLoading={isLoading}
            isError={fetchError != null}
            errorEmptyState={
              <AgenticFetchError
                error={fetchError}
                onRetry={() => void refetch()}
                headingLevel="h3"
              />
            }
            numRenderedColumns={2}
          >
            <Tbody>
              {collections.map((collection) => (
                <Tr key={collection.id}>
                  <Td dataLabel={t("terms.skillCollection")}>
                    <Link
                      to={generatePath(DevPaths.skillCollectionDetails, {
                        collectionId: String(collection.id),
                      })}
                    >
                      {collection.name}
                    </Link>
                  </Td>
                  <Td dataLabel={t("terms.agents")}>
                    <CollectionAgentsCell
                      collectionId={collection.id}
                      agentUses={agentUsesQuery.agentUses}
                      isLoading={agentUsesQuery.isLoading}
                    />
                  </Td>
                </Tr>
              ))}
            </Tbody>
          </ConditionalTableBody>
        </Table>
      )}
    </DetailSection>
  );
};

const UsedInPlansSection: React.FC<SkillUsageTabProps> = ({
  skill,
  plansQuery: { skillPlans: plans, isLoading, fetchError, refetch },
}) => {
  const { t } = useTranslation();
  const [isViewAllOpen, setIsViewAllOpen] = React.useState(false);
  const { counted, excluded } = React.useMemo(
    () => skillPlanRows(plans ?? []),
    [plans]
  );
  const hasRows = counted.length + excluded.length > 0;
  // Without `skillPlans` the UI works out the plans itself, from the agents and
  // their collections only.
  const hasTargetProfiles =
    capabilities.skillPlans &&
    capabilities.hubScopeSkills &&
    capabilities.targetProfilePlans;
  const isInAnyPlan = servedAssociations(skill)?.some(
    ({ scope }) => scope === "archetype" || scope === "application"
  );

  let content: React.ReactNode;
  if (isLoading) {
    content = (
      <Skeleton
        width="16rem"
        screenreaderText={t("agentic.plan.loadingPlans")}
      />
    );
  } else if (fetchError != null) {
    content = (
      <AgenticFetchError
        error={fetchError}
        onRetry={() => void refetch()}
        headingLevel="h3"
      />
    );
  } else if (plans == null) {
    content = <EmptyTextMessage message={t("agentic.common.unavailable")} />;
  } else if (!hasRows) {
    content = (
      <SectionEmpty>
        {hasTargetProfiles
          ? t("agentic.skillDetail.noPlans")
          : t("agentic.skillDetail.noPlansAgents")}
      </SectionEmpty>
    );
  } else {
    content = (
      <>
        <SkillPlansTable
          aria-label={t("agentic.skillDetail.usedInPlans")}
          plans={counted.slice(0, MAX_PLANS)}
          excludedPlans={excluded}
        />
        {counted.length > MAX_PLANS && (
          <Button
            variant="link"
            isInline
            className={spacing.mtSm}
            onClick={() => setIsViewAllOpen(true)}
          >
            {t("agentic.skillDetail.viewAll", { count: counted.length })}
          </Button>
        )}
      </>
    );
  }

  return (
    <DetailSection
      title={
        fetchError == null && counted.length > 0
          ? t("agentic.agentDetail.usedInPlansCount", {
              count: counted.length,
            })
          : t("agentic.skillDetail.usedInPlans")
      }
      description={
        fetchError != null || !hasRows
          ? undefined
          : [
              t("agentic.skillDetail.usedInPlansDescription"),
              ...(isInAnyPlan ? [t("agentic.skillDetail.usedInAnyPlan")] : []),
            ].join(" ")
      }
    >
      {content}
      {isViewAllOpen && (
        <SkillUsageModal
          title={t("agentic.plan.plansTitle")}
          description={t("agentic.skillDetail.plansDialogDescription", {
            skill: skill.name,
          })}
          items={counted.map((row) => ({ ...row, ...row.plan }))}
          onClose={() => setIsViewAllOpen(false)}
        >
          {(pagePlans, noDataEmptyState) => (
            <SkillPlansTable
              aria-label={t("agentic.plan.plansTitle")}
              plans={pagePlans}
              noDataEmptyState={noDataEmptyState}
            />
          )}
        </SkillUsageModal>
      )}
    </DetailSection>
  );
};
