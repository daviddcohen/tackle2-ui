import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, generatePath } from "react-router-dom";
import {
  Content,
  ExpandableSection,
  ExpandableSectionVariant,
  Label,
  LabelGroup,
  Stack,
  StackItem,
} from "@patternfly/react-core";
import textStyles from "@patternfly/react-styles/css/utilities/Text/text";
import { Table, Tbody, Td, Th, Thead, Tr } from "@patternfly/react-table";

import { DevPaths } from "@app/Paths";
import {
  Agent,
  EntityRef,
  MigrationPlan,
  Model,
  planStagesInOrder,
} from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { EmptyTextMessage } from "@app/components/EmptyTextMessage";
import { ConditionalTableBody } from "@app/components/TableControls";
import { BreadcrumbEntry, breadcrumbTo } from "@app/hooks/useBreadcrumbs";
import { useFetchSkills } from "@app/queries/agentic";
import { formatDate } from "@app/utils/utils";

import {
  DetailFacts,
  DetailSection,
  DetailSections,
  LinkLabels,
  MAX_LABELS,
  SectionEmpty,
} from "../../components/detail-section";
import { useLoadPolicyMarker } from "../../components/load-policy-marker";
import { NotReadyAlert } from "../../components/not-ready-alert";
import { AgentModel } from "../components/agent-model";

export interface AgentDetailsTabProps {
  agent: Agent;
  /** The agent's model record, once the models query has it. */
  gateway?: Model;
  /** The models query failed, so the model's provider and status are unknown. */
  isGatewayUnavailable?: boolean;
  /** The models query is still loading. */
  isGatewayLoading?: boolean;
  /** Plans with a stage assigned to the agent; read only once the plans query succeeded. */
  plansUsingAgent: MigrationPlan[];
  isLoadingPlans: boolean;
  plansError: unknown;
  /** The agent page's trail, so its links come back here. */
  linkCrumbs: BreadcrumbEntry[];
}

/**
 * The Details tab: the facts, then the
 * Persona prompt, Parameters and Used in migration plans sections.
 */
export const AgentDetailsTab: React.FC<AgentDetailsTabProps> = ({
  agent,
  gateway,
  isGatewayUnavailable,
  isGatewayLoading,
  plansUsingAgent,
  isLoadingPlans,
  plansError,
  linkCrumbs,
}) => {
  const { t } = useTranslation();
  const linkTo = (pathname: string) => breadcrumbTo(pathname, "", linkCrumbs);
  const none = <EmptyTextMessage message={t("terms.none")} />;
  const unavailable = (
    <EmptyTextMessage message={t("agentic.common.unavailable")} />
  );
  const collections = agent.skillCollections ?? [];

  // The agent holds skill refs; the skills list says which are rules.
  const { skills } = useFetchSkills();
  const markerOf = useLoadPolicyMarker();
  const skillMarker = (id: string) =>
    markerOf(skills.find((skill) => skill.id === id)?.loadPolicy);

  /** A set-valued fact: link labels, even for one item. */
  const linkLabels = (
    refs: EntityRef[],
    pathOf: (id: string) => string,
    markerFor?: (id: string) => ReturnType<typeof skillMarker>
  ) =>
    refs.length === 0 ? (
      none
    ) : (
      <LinkLabels
        items={refs.map((ref) => ({
          id: ref.id,
          name: ref.name,
          marker: markerFor?.(ref.id),
          to: linkTo(pathOf(ref.id)),
        }))}
      />
    );

  const facts: [string, React.ReactNode][] = [
    [
      t("agentic.agent.model"),
      <AgentModel
        key="model"
        model={agent.model}
        gateway={gateway}
        isGatewayUnavailable={isGatewayUnavailable}
        isGatewayLoading={isGatewayLoading}
        isInline
      />,
    ],
    [
      t("agentic.agent.skills"),
      linkLabels(
        agent.skills,
        (skillId) => generatePath(DevPaths.skillDetails, { skillId }),
        skillMarker
      ),
    ],
    [
      t("agentic.agent.skillCollections"),
      collections.length === 0 ? (
        none
      ) : (
        <Stack>
          <StackItem>
            {linkLabels(collections, (collectionId) =>
              generatePath(DevPaths.skillCollectionDetails, { collectionId })
            )}
          </StackItem>
          <StackItem>
            <Content component="small" className={textStyles.textColorSubtle}>
              {t("agentic.agent.skillCollectionsHelp")}
            </Content>
          </StackItem>
        </Stack>
      ),
    ],
    // Without agent capabilities the server stores none on any Agent: the
    // fact is hidden.
    ...(capabilities.agentCapabilities
      ? [
          [
            t("agentic.agent.capabilities"),
            agent.capabilities.length === 0 ? (
              none
            ) : (
              <LabelGroup
                isCompact
                numLabels={MAX_LABELS}
                collapsedText={t("terms.moreCount", {
                  count: agent.capabilities.length - MAX_LABELS,
                })}
                expandedText={t("terms.showLess")}
              >
                {agent.capabilities.map((capability, index) => (
                  <Label key={index} variant="outline" isCompact>
                    {capability}
                  </Label>
                ))}
              </LabelGroup>
            ),
          ] as [string, React.ReactNode],
        ]
      : []),
    [
      t("agentic.agentDetail.createdAt"),
      agent.createTime ? formatDate(new Date(agent.createTime)) : unavailable,
    ],
    [
      t("agentic.agentDetail.updatedAt"),
      agent.updateTime ? formatDate(new Date(agent.updateTime)) : unavailable,
    ],
  ];

  // Prose, one paragraph per line, never monospace.
  const promptParagraphs = agent.prompt
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);

  const plans = [...plansUsingAgent].sort((a, b) =>
    a.name.localeCompare(b.name)
  );
  const hasPlans = !isLoadingPlans && plansError == null;

  return (
    <DetailSections>
      {agent.readiness?.ready === false && (
        <NotReadyAlert
          title={t("agentic.agent.notReadyTitle")}
          body={t("agentic.agent.notReadyBody")}
          message={agent.readiness.message}
        />
      )}
      <DetailFacts facts={facts} />

      <DetailSection title={t("agentic.agent.personaPrompt")}>
        {promptParagraphs.length === 0 ? (
          <SectionEmpty>
            {t("agentic.agentDetail.noPersonaPrompt")}
          </SectionEmpty>
        ) : (
          // A long prompt shows its first lines with Show more.
          <ExpandableSection
            variant={ExpandableSectionVariant.truncate}
            truncateMaxLines={8}
            toggleTextCollapsed={t("terms.showMore")}
            toggleTextExpanded={t("terms.showLess")}
          >
            <Content>
              {promptParagraphs.map((paragraph, index) => (
                <Content key={index} component="p">
                  {paragraph}
                </Content>
              ))}
            </Content>
          </ExpandableSection>
        )}
      </DetailSection>

      <DetailSection title={t("agentic.agent.parameters")}>
        {agent.parameters.length === 0 ? (
          <SectionEmpty>{t("agentic.agentDetail.noParameters")}</SectionEmpty>
        ) : (
          <Table aria-label={t("agentic.agent.parameters")} variant="compact">
            <Thead>
              <Tr>
                <Th width={20}>{t("terms.name")}</Th>
                <Th modifier="fitContent">
                  {t("agentic.agent.parameterType")}
                </Th>
                <Th modifier="fitContent">
                  {t("agentic.agentDetail.parameterDefault")}
                </Th>
                <Th>{t("terms.description")}</Th>
              </Tr>
            </Thead>
            <Tbody>
              {/* The Hub does not keep parameter names unique: key by position too. */}
              {agent.parameters.map((parameter, index) => (
                <Tr key={`${index}-${parameter.name}`}>
                  <Td dataLabel={t("terms.name")}>
                    <span className={textStyles.fontFamilyMonospace}>
                      {parameter.name}
                    </span>
                  </Td>
                  <Td dataLabel={t("agentic.agent.parameterType")}>
                    {t(`agentic.agent.parameterTypes.${parameter.type}`)}
                  </Td>
                  <Td
                    modifier="nowrap"
                    dataLabel={t("agentic.agentDetail.parameterDefault")}
                  >
                    {parameter.defaultValue ? (
                      <span className={textStyles.fontFamilyMonospace}>
                        {parameter.defaultValue}
                      </span>
                    ) : (
                      none
                    )}
                  </Td>
                  <Td dataLabel={t("terms.description")}>
                    {parameter.description || none}
                  </Td>
                </Tr>
              ))}
            </Tbody>
          </Table>
        )}
      </DetailSection>

      <DetailSection
        title={
          hasPlans && plans.length > 0
            ? t("agentic.agentDetail.usedInPlansCount", { count: plans.length })
            : t("agentic.agentDetail.usedInPlans")
        }
      >
        {hasPlans && plans.length === 0 ? (
          <SectionEmpty>{t("agentic.agentDetail.notUsedInPlans")}</SectionEmpty>
        ) : (
          <Table
            aria-label={t("agentic.agentDetail.usedInPlans")}
            variant="compact"
          >
            <Thead>
              <Tr>
                <Th width={40}>{t("agentic.entity.migrationPlan")}</Th>
                <Th>{t("agentic.agentDetail.stagesLabel")}</Th>
              </Tr>
            </Thead>
            {/* The plans are a second query: a spinner or the error, never a false empty. */}
            <ConditionalTableBody
              isLoading={isLoadingPlans}
              isError={plansError != null}
              isNoData={false}
              numRenderedColumns={2}
            >
              <Tbody>
                {plans.map((plan) => (
                  <Tr key={plan.id}>
                    <Td dataLabel={t("agentic.entity.migrationPlan")}>
                      <Link
                        {...linkTo(
                          generatePath(DevPaths.migrationPlanDetails, {
                            planId: plan.id,
                          })
                        )}
                      >
                        {plan.name}
                      </Link>
                    </Td>
                    <Td dataLabel={t("agentic.agentDetail.stagesLabel")}>
                      {planStagesInOrder(plan)
                        .filter((stage) => stage.agent?.id === agent.id)
                        // Numbered, as the skill page names stages.
                        .map((stage) =>
                          stage.name
                            ? t("agentic.plan.stageTitle", {
                                number: stage.order,
                                stage: stage.name,
                              })
                            : t("agentic.plan.stageNumber", {
                                number: stage.order,
                              })
                        )
                        .join(", ")}
                    </Td>
                  </Tr>
                ))}
              </Tbody>
            </ConditionalTableBody>
          </Table>
        )}
      </DetailSection>
    </DetailSections>
  );
};
