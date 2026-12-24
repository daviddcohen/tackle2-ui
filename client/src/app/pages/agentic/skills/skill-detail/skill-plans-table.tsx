import * as React from "react";
import { Trans, useTranslation } from "react-i18next";
import { Link, generatePath } from "react-router";
import { Content, Flex, FlexItem, Label } from "@patternfly/react-core";
import textStyles from "@patternfly/react-styles/css/utilities/Text/text";
import { Table, Tbody, Td, Th, Thead, Tr } from "@patternfly/react-table";

import { DevPaths } from "@app/Paths";
import { SkillPlacement, SkillPlan } from "@app/agentic";
import { ConditionalTableBody } from "@app/components/TableControls";
import { SkillOriginList } from "@app/pages/agentic/components/skill-origin";
import { TransLink } from "@app/pages/agentic/components/trans-text";

export interface SkillPlansTableProps {
  "aria-label": string;
  /** The plans that get the skill (`skillPlanRows`), one row per stage. */
  plans: SkillPlan[];
  /** The plans that exclude it, one row each, after the others. */
  excludedPlans?: SkillPlan[];
  /** Shown under the header when there is no plan. */
  noDataEmptyState?: React.ReactNode;
}

export const SkillPlansTable: React.FC<SkillPlansTableProps> = ({
  "aria-label": ariaLabel,
  plans,
  excludedPlans = [],
  noDataEmptyState,
}) => {
  const { t } = useTranslation();
  const planHeader = t("agentic.entity.migrationPlan");
  const stageHeader = t("terms.stage");
  const fromHeader = t("agentic.stageSkills.from");
  return (
    <Table aria-label={ariaLabel} variant="compact">
      <Thead>
        <Tr>
          <Th width={30}>{planHeader}</Th>
          <Th width={30}>{stageHeader}</Th>
          <Th>{fromHeader}</Th>
        </Tr>
      </Thead>
      <ConditionalTableBody
        isNoData={plans.length + excludedPlans.length === 0}
        noDataEmptyState={noDataEmptyState}
        numRenderedColumns={3}
      >
        {plans.map(({ plan, placements }) => (
          <Tbody key={plan.id}>
            {placements.map((placement, index) => (
              <Tr
                key={placement.stage?.order ?? "every-stage"}
                // Under a spanned plan cell the Stage cell comes first: PF's
                // reset keeps it aligned with the Stage column.
                resetOffset={index > 0}
              >
                {/* On a narrow screen nothing spans, so each row names the plan. */}
                <Td
                  dataLabel={planHeader}
                  {...(index === 0
                    ? { rowSpan: placements.length }
                    : { visibility: ["hiddenOnMd"] })}
                >
                  <PlanLink plan={plan} />
                </Td>
                <Td dataLabel={stageHeader}>
                  <StageCell placement={placement} />
                </Td>
                <Td dataLabel={fromHeader}>
                  <SkillOriginList origins={placement.from} hasLinks />
                </Td>
              </Tr>
            ))}
          </Tbody>
        ))}
        {excludedPlans.map(({ plan }) => (
          <Tbody key={plan.id}>
            <Tr>
              <Td dataLabel={planHeader}>
                <WithExcluded isExcluded>
                  <PlanLink plan={plan} />
                </WithExcluded>
              </Td>
              <Td colSpan={2} className={textStyles.textColorSubtle}>
                {t("agentic.skillDetail.excludedNotCounted")}
              </Td>
            </Tr>
          </Tbody>
        ))}
      </ConditionalTableBody>
    </Table>
  );
};

const PlanLink: React.FC<Pick<SkillPlan, "plan">> = ({ plan }) => (
  <Link
    to={generatePath(DevPaths.migrationPlanDetails, {
      planId: String(plan.id),
    })}
  >
    {plan.name}
  </Link>
);

const WithExcluded: React.FC<{
  isExcluded: boolean;
  children: React.ReactNode;
}> = ({ isExcluded, children }) => {
  const { t } = useTranslation();
  return (
    <Flex
      spaceItems={{ default: "spaceItemsSm" }}
      alignItems={{ default: "alignItemsCenter" }}
    >
      <FlexItem>{children}</FlexItem>
      {isExcluded && (
        <FlexItem>
          <Label variant="outline" isCompact>
            {t("agentic.stageSkills.excluded")}
          </Label>
        </FlexItem>
      )}
    </Flex>
  );
};

const StageCell: React.FC<{ placement: SkillPlacement }> = ({ placement }) => {
  const { t } = useTranslation();
  const { stage, from, excluded } = placement;
  // The origins of a stage name the agent that runs it.
  const agent = from
    .map((origin) => ("agent" in origin ? origin.agent : undefined))
    .find((ref) => ref != null);
  return (
    <>
      <WithExcluded isExcluded={excluded}>
        {stage == null
          ? t("agentic.stageSkills.everyStage")
          : stage.name
            ? t("agentic.plan.stageTitle", {
                number: stage.order,
                stage: stage.name,
              })
            : t("agentic.plan.stageNumber", { number: stage.order })}
      </WithExcluded>
      {agent != null && (
        <Content component="small" className={textStyles.textColorSubtle}>
          <Trans
            t={t}
            i18nKey="agentic.stageSkills.runBy"
            components={{
              agentLink: (
                <TransLink
                  to={generatePath(DevPaths.agentDetails, {
                    agentId: String(agent.id),
                  })}
                  text={agent.name}
                />
              ),
            }}
          />
        </Content>
      )}
    </>
  );
};
