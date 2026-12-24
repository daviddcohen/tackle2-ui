import * as React from "react";
import { useTranslation } from "react-i18next";
import { PageSection } from "@patternfly/react-core";

import {
  Agent,
  MigrationPlan,
  ModelProjection,
  getPlanConfigurationChecks,
  planStagesInOrder,
} from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";

import {
  DetailFacts,
  DetailSection,
  DetailSections,
} from "../../components/detail-section";
import { expandRowRanges } from "../../components/expand-row-ranges";
import { PlanConfigurationAlert } from "../components/plan-configuration-alert";
import { StagesTable } from "../components/stages-table";
import { TargetProfileCount } from "../components/target-profiles";

export interface PlanDetailsTabProps {
  migrationPlan: MigrationPlan;
  /** Undefined while the agents and models load or after that failed. */
  agents: Agent[] | undefined;
  models: ModelProjection[] | undefined;
  isLoadingConfiguration: boolean;
  canViewModels: boolean;
  onEdit?: () => void;
  onOpenTargetProfiles?: () => void;
}

export const PlanDetailsTab: React.FC<PlanDetailsTabProps> = ({
  migrationPlan,
  agents,
  models,
  isLoadingConfiguration,
  canViewModels,
  onEdit,
  onOpenTargetProfiles,
}) => {
  const { t } = useTranslation();
  const { migrationPaths } = migrationPlan;
  const configurationChecks = getPlanConfigurationChecks(
    migrationPlan,
    agents,
    models
  );
  const hasConfigurationIssue = configurationChecks.some(
    (check) => check.status === "issue"
  );

  return (
    <PageSection hasBodyWrapper={false}>
      <DetailSections>
        {hasConfigurationIssue && (
          <PlanConfigurationAlert
            plan={migrationPlan}
            checks={configurationChecks}
            agents={agents ?? []}
            models={models ?? []}
            canViewModels={canViewModels}
            onEdit={onEdit}
          />
        )}
        {capabilities.targetProfilePlans && (
          <DetailFacts
            facts={[
              [
                t("terms.targetProfiles"),
                <TargetProfileCount
                  key="targetProfiles"
                  planId={migrationPlan.id}
                  migrationPaths={migrationPaths}
                  onOpenTab={onOpenTargetProfiles}
                />,
              ],
            ]}
          />
        )}
        <DetailSection title={t("terms.stages")}>
          <StagesTable
            aria-label={t("terms.stages")}
            rows={planStagesInOrder(migrationPlan).map((stage) => ({
              key: stage.id,
              name: stage.name,
              agentId: stage.agent.id,
              agentName: stage.agent.name,
              instructions: stage.instructions,
              requiresApproval: stage.requiresApproval,
            }))}
            agents={agents}
            models={models}
            isLoading={isLoadingConfiguration}
            rowIndexOffset={expandRowRanges.planStages}
            hasLinks
          />
        </DetailSection>
      </DetailSections>
    </PageSection>
  );
};
