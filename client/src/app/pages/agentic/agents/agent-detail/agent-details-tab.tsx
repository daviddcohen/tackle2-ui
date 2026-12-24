import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, generatePath } from "react-router";
import {
  Content,
  ExpandableSection,
  ExpandableSectionVariant,
  Label,
  LabelGroup,
} from "@patternfly/react-core";
import accessibility from "@patternfly/react-styles/css/utilities/Accessibility/accessibility";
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
import { useFetchSkills } from "@app/queries/agentic";
import { formatDate, universalComparator } from "@app/utils/utils";

import {
  DetailFacts,
  DetailSection,
  DetailSections,
  LinkLabels,
  MAX_LABELS,
} from "../../components/detail-section";
import { useLoadPolicyMarker } from "../../components/load-policy-marker";
import { NotReadyAlert } from "../../components/not-ready-alert";
import { AgentModels } from "../components/agent-model";

export interface AgentDetailsTabProps {
  agent: Agent;
  gateways: Model[];
  isGatewayUnavailable?: boolean;
  isGatewayLoading?: boolean;
  plansUsingAgent: MigrationPlan[];
  isLoadingPlans: boolean;
  plansError: unknown;
}

export const AgentDetailsTab: React.FC<AgentDetailsTabProps> = ({
  agent,
  gateways,
  isGatewayUnavailable,
  isGatewayLoading,
  plansUsingAgent,
  isLoadingPlans,
  plansError,
}) => {
  const { t } = useTranslation();
  const none = <EmptyTextMessage message={t("terms.none")} />;
  const unavailable = (
    <EmptyTextMessage message={t("agentic.common.unavailable")} />
  );
  const collections = agent.skillCollections ?? [];

  // Only the skills list says which skills are always followed.
  const { skills } = useFetchSkills();
  const markerOf = useLoadPolicyMarker();
  const skillMarker = (id: string) =>
    markerOf(skills.find((skill) => skill.id === id)?.loadPolicy);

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
          to: pathOf(ref.id),
        }))}
      />
    );

  const facts: [string, React.ReactNode][] = [
    [
      t("terms.model"),
      <AgentModels
        key="model"
        agent={agent}
        gateways={gateways}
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
      linkLabels(collections, (collectionId) =>
        generatePath(DevPaths.skillCollectionDetails, { collectionId })
      ),
    ],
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

  const promptParagraphs = agent.prompt
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);

  const plans = [...plansUsingAgent].sort((a, b) =>
    universalComparator(a.name, b.name)
  );
  const hasPlans = !isLoadingPlans && plansError == null;

  return (
    <DetailSections>
      {agent.readiness?.ready === false && (
        <NotReadyAlert
          title={t("agentic.agent.notReadyTitle")}
          message={agent.readiness.message}
        />
      )}
      <DetailFacts facts={facts} />

      <DetailSection title={t("agentic.agent.personaPrompt")}>
        {promptParagraphs.length === 0 ? (
          <EmptyTextMessage message={t("terms.none")} />
        ) : (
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
          <EmptyTextMessage message={t("terms.none")} />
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
              {agent.parameters.map((parameter) => (
                <Tr key={parameter.name}>
                  <Td dataLabel={t("terms.name")}>
                    <span className={textStyles.fontFamilyMonospace}>
                      {parameter.name}
                      {parameter.required && (
                        <>
                          <span
                            className={textStyles.textColorStatusDanger}
                            aria-hidden="true"
                          >
                            &nbsp;*
                          </span>
                          <span className={accessibility.screenReader}>
                            {` (${t("agentic.agent.parameterRequired")})`}
                          </span>
                        </>
                      )}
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
          <EmptyTextMessage message={t("terms.none")} />
        ) : (
          <Table
            aria-label={t("agentic.agentDetail.usedInPlans")}
            variant="compact"
          >
            <Thead>
              <Tr>
                <Th width={40}>{t("agentic.entity.migrationPlan")}</Th>
                <Th>{t("terms.stages")}</Th>
              </Tr>
            </Thead>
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
                        to={generatePath(DevPaths.migrationPlanDetails, {
                          planId: plan.id,
                        })}
                      >
                        {plan.name}
                      </Link>
                    </Td>
                    <Td dataLabel={t("terms.stages")}>
                      {planStagesInOrder(plan)
                        .filter((stage) => stage.agent?.id === agent.id)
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
