import * as React from "react";
import { useTranslation } from "react-i18next";
import { generatePath } from "react-router-dom";
import {
  Alert,
  AlertActionLink,
  Button,
  PageSection,
  Skeleton,
  Tooltip,
} from "@patternfly/react-core";
import textStyles from "@patternfly/react-styles/css/utilities/Text/text";

import { DevPaths } from "@app/Paths";
import {
  Agent,
  MigrationPlan,
  ModelProjection,
  getPlanConfigurationChecks,
  planStagesInOrder,
} from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { EmptyTextMessage } from "@app/components/EmptyTextMessage";
import { BreadcrumbEntry, breadcrumbTo } from "@app/hooks/useBreadcrumbs";
import { useLinkComponent } from "@app/hooks/useLinkComponent";
import { planApplicationsLocation } from "@app/pages/agentic/paths";
import { PlanSkillsQuery } from "@app/queries/agentic";

import { ConfigurationStatus } from "../../components/agentic-status";
import { CountLink } from "../../components/count-link";
import {
  DetailFacts,
  DetailSection,
  DetailSections,
} from "../../components/detail-section";
import { expandRowRanges } from "../../components/expand-row-ranges";
import { PlanSkillsSection } from "../../components/plan-skills-section";
import { StageSkillsTable } from "../../components/stage-skills-table";
import { PlanConfigurationAlert } from "../components/plan-configuration-alert";
import { StagesTable } from "../components/stages-table";
import { TargetProfilesFact } from "../components/target-profiles";

export interface PlanDetailsTabProps {
  migrationPlan: MigrationPlan;
  /** Loaded agents and models; undefined while loading or after an error. */
  agents: Agent[] | undefined;
  models: ModelProjection[] | undefined;
  /** Agents or models have not answered yet. */
  isLoadingConfiguration: boolean;
  /** Users who can open Models get "View models". */
  canViewModels: boolean;
  /** Passed with the plan write scope: the configuration alert's edit fix. */
  onEdit?: () => void;
  /** The plan's skill resolution (Skills by stage). */
  skillsQuery: PlanSkillsQuery;
  /** The trail links from this page carry. */
  planChildCrumbs: BreadcrumbEntry[];
  /** The Runs fact's count switches to the Runs tab. */
  onShowRuns: () => void;
}

/**
 * The plan page's Details tab: the configuration alert, the not-assigned
 * note, the facts, Stages and Skills by stage. The alerts sit directly
 * under the page title, so their titles are `h2`, like the sections.
 */
export const PlanDetailsTab: React.FC<PlanDetailsTabProps> = ({
  migrationPlan,
  agents,
  models,
  isLoadingConfiguration,
  canViewModels,
  onEdit,
  skillsQuery,
  planChildCrumbs,
  onShowRuns,
}) => {
  const { t } = useTranslation();
  // Plans are assigned on an archetype's Target profiles page.
  const ArchetypesLink = useLinkComponent(
    breadcrumbTo(DevPaths.archetypes, "", planChildCrumbs)
  );
  const configurationRef = React.useRef<HTMLSpanElement>(null);

  // Without target profile plans the server reports neither the paths nor
  // the applications.
  const migrationPaths = capabilities.targetProfilePlans
    ? migrationPlan.migrationPaths
    : undefined;
  const impact = capabilities.targetProfilePlans
    ? migrationPlan.applicationImpact
    : undefined;
  const runCount = migrationPlan.runCount;
  const configurationChecks = getPlanConfigurationChecks(
    migrationPlan,
    agents,
    models
  );
  const notEvaluatedDetails = configurationChecks
    .filter((check) => check.status === "notEvaluated")
    .map((check) => t(check.detailKey, check.detailValues))
    .join(" ");
  const configurationStatus = (
    <ConfigurationStatus checks={configurationChecks} />
  );
  const childLink = (pathname: string, search = "") =>
    breadcrumbTo(pathname, search, planChildCrumbs);

  // The configuration alert says what is wrong; the Configuration fact
  // would repeat it with another count, so it shows only without the alert
  // (Ready, Not evaluated).
  const hasConfigurationIssue = configurationChecks.some(
    (check) => check.status === "issue"
  );
  const facts: [string, React.ReactNode][] = [
    // Without target profile plans no plan has either: both are hidden.
    ...(capabilities.targetProfilePlans
      ? [
          [
            t("terms.targetProfiles"),
            <TargetProfilesFact
              key="profiles"
              migrationPaths={migrationPaths}
              linkCrumbs={planChildCrumbs}
            />,
          ] as [string, React.ReactNode],
          [
            t("terms.applications"),
            impact == null ? (
              <EmptyTextMessage message={t("agentic.common.unavailable")} />
            ) : impact.matching === 0 ? (
              <EmptyTextMessage message={t("terms.none")} />
            ) : (
              <CountLink
                to={planApplicationsLocation(migrationPlan.id, planChildCrumbs)}
              >
                {t("agentic.plan.applicationCount", { count: impact.matching })}
              </CountLink>
            ),
          ] as [string, React.ReactNode],
        ]
      : []),
    [
      t("agentic.plan.runs"),
      runCount == null ? (
        <EmptyTextMessage message={t("agentic.common.unavailable")} />
      ) : runCount === 0 ? (
        <EmptyTextMessage message={t("terms.none")} />
      ) : (
        // The Runs tab of this page: switch tabs, do not navigate.
        <Button
          variant="link"
          isInline
          className={textStyles.textNowrap}
          onClick={onShowRuns}
        >
          {t("agentic.plan.runCount", { count: runCount })}
        </Button>
      ),
    ],
  ];
  if (!hasConfigurationIssue) {
    facts.push([
      t("agentic.plan.configuration"),
      isLoadingConfiguration ? (
        <Skeleton width="8rem" screenreaderText={t("terms.loading")} />
      ) : notEvaluatedDetails ? (
        // The focusable status reads with its reason as its description.
        <>
          <span tabIndex={0} ref={configurationRef}>
            {configurationStatus}
          </span>
          <Tooltip
            content={notEvaluatedDetails}
            triggerRef={configurationRef}
            aria="describedby"
          />
        </>
      ) : (
        configurationStatus
      ),
    ]);
  }

  const skillsTableProps = {
    context: "plan" as const,
    rowIndexOffset: expandRowRanges.planSkills,
    "aria-label": t("agentic.stageSkills.title"),
  };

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
        {migrationPaths?.length === 0 && (
          <Alert
            variant="info"
            isInline
            title={t("agentic.plan.notAssignedTitle")}
            component="h2"
            actionLinks={
              <AlertActionLink component={ArchetypesLink}>
                {t("agentic.execution.goToArchetypes")}
              </AlertActionLink>
            }
          >
            {t("agentic.plan.notAssignedBody")}
          </Alert>
        )}
        <DetailFacts facts={facts} />
        <DetailSection
          title={t("agentic.plan.stages")}
          description={t("agentic.plan.stagesDescription")}
        >
          <StagesTable
            aria-label={t("agentic.plan.stages")}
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
            agentLinkTo={(agentId) =>
              childLink(generatePath(DevPaths.agentDetails, { agentId }))
            }
          />
        </DetailSection>
        {/* Without plan skill resolution no plan reports them: the section
            is left out rather than read Unavailable on every plan. */}
        {capabilities.planSkillResolve && (
          <DetailSection
            title={t("agentic.stageSkills.title")}
            // The Every stage note sits here, after the first sentence:
            // the table's Every stage title carries only the subtitle that
            // every context shows. Without target profile plans there is no
            // such note to give (as in the wizard's Skills step).
            description={t("agentic.planDetail.skillsByStageDescription", {
              everyStage: !capabilities.targetProfilePlans
                ? ""
                : (migrationPaths ?? []).length > 0
                  ? t("agentic.stageSkills.everyStagePlanNote")
                  : t("agentic.stageSkills.everyStageNoPath"),
            }).trimEnd()}
          >
            <PlanSkillsSection
              query={skillsQuery}
              // In the same wrapper as the result, so the table stays in
              // place (its skeleton rows fill in) when the skills arrive.
              loading={
                <div tabIndex={-1}>
                  <StageSkillsTable
                    {...skillsTableProps}
                    skills={undefined}
                    isLoading
                  />
                </div>
              }
              unavailable={
                <StageSkillsTable
                  {...skillsTableProps}
                  skills={undefined}
                  unavailableText={t("agentic.planDetail.skillsNotAvailable")}
                />
              }
            >
              {(skills, resultRef) => (
                <div ref={resultRef} tabIndex={-1}>
                  <StageSkillsTable
                    {...skillsTableProps}
                    skills={skills}
                    linkTo={childLink}
                  />
                </div>
              )}
            </PlanSkillsSection>
          </DetailSection>
        )}
      </DetailSections>
    </PageSection>
  );
};
