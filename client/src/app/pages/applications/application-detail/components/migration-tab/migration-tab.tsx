import * as React from "react";
import { AxiosError } from "axios";
import { useTranslation } from "react-i18next";
import { useLocation } from "react-router-dom";
import { Alert, Button } from "@patternfly/react-core";

import {
  StageRun,
  UNCONFIGURED_MIGRATION,
  applicationStageAgentRun,
  getMigrationDisplayStatus,
  getStageAttention,
  isPreflightReady,
  isTerminalRunPhase,
  planRunForApplication,
  withApplicationAgentRuns,
} from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { useHasSomeScopes } from "@app/auth";
import { AppPlaceholder } from "@app/components/AppPlaceholder";
import { NotificationsContext } from "@app/components/NotificationsContext";
import {
  AgenticFetchAlert,
  AgenticFetchError,
} from "@app/components/agentic-fetch-error";
import {
  BreadcrumbEntry,
  LinkTarget,
  breadcrumbTo,
} from "@app/hooks/useBreadcrumbs";
import { ApplicationStagesTable } from "@app/pages/agentic/components/application-stages-table";
import {
  DetailSections,
  SectionEmpty,
} from "@app/pages/agentic/components/detail-section";
import { useRunMigrationPlanLauncher } from "@app/pages/agentic/components/run-migration-plan/run-migration-plan-launcher";
import { StageAttentionAlert } from "@app/pages/agentic/components/stage-attention-alert";
import { planRunPath } from "@app/pages/agentic/paths";
import {
  useFetchApplicationMigrations,
  useFetchPlanRun,
  useFetchPlanRunAgentRuns,
  useFetchPlanRuns,
  useResolveApplicationMigrationRequestMutation,
} from "@app/queries/agentic";
import { agenticWorkflowRunsCreateScopes } from "@app/scopes";
import { getAxiosErrorMessage } from "@app/utils/utils";

import { DecoratedApplication } from "../../../useDecoratedApplications";

import { CommitsSection } from "./commits-section";
import { LATEST_PLAN_RUN_HEADING_ID, LatestPlanRun } from "./latest-plan-run";
import { latestRunPlanNote } from "./latest-run-plan-note";
import { stageRunTo } from "./links";
import { MigrationFacts } from "./migration-facts";
import { shownPath } from "./migration-paths";
import { NoMigrationPlan } from "./no-migration-plan";
import { RunUnavailableAlert } from "./run-unavailable-alert";

interface MigrationTabProps {
  application: DecoratedApplication;
  applicationId: number;
  /** Breadcrumb trail for links that leave the application. */
  linkCrumbs: BreadcrumbEntry[];
}

/**
 * The application's agentic migration:
 * the one attention alert when something needs a person, the facts, its
 * latest plan run (facts and stages) and, once it succeeded, the commits.
 */
export const MigrationTab: React.FC<MigrationTabProps> = ({
  application,
  applicationId,
  linkCrumbs,
}) => {
  const { t } = useTranslation();
  const location = useLocation();
  const { pushNotification } = React.useContext(NotificationsContext);
  const canManageRun = useHasSomeScopes(agenticWorkflowRunsCreateScopes);
  // Approve and Reject exist only where the server keeps stage approvals.
  const canDecide = canManageRun && capabilities.stageApproval;
  const linkTo = (pathname: string, search = "") =>
    breadcrumbTo(pathname, search, linkCrumbs);

  const { migrations, isLoading, fetchError, refetch, lastUpdatedAt } =
    useFetchApplicationMigrations([applicationId]);
  // An application the aggregate omits has no Plan: not configured.
  const migration = migrations[applicationId] ?? UNCONFIGURED_MIGRATION;

  // The attention alert and the latest plan run's facts read the run
  // itself, like the run page. Each application of the run has its own
  // workflow run: a failure here is this application's own, and a decision
  // posted here moves only this application's run.
  const {
    planRun,
    isLoading: isLoadingRun,
    fetchError: runError,
  } = useFetchPlanRun(migration.planRun?.id);
  // The run's agent runs (the same read as the run's own): this
  // application's stage ends and failure reason where the view has none.
  const { agentRuns } = useFetchPlanRunAgentRuns(
    migration.planRun?.id,
    planRun?.status
  );
  // Once this application's run has ended, its stages that never ran read
  // "Not run", whether or not the other applications' runs go on.
  const runEnded = isTerminalRunPhase(migration.runPhase ?? planRun?.status);
  const migrationStages = React.useMemo(
    () =>
      withApplicationAgentRuns(
        migration.stages,
        planRun,
        agentRuns,
        applicationId
      ),
    [migration.stages, planRun, agentRuns, applicationId]
  );
  // How many plan runs include the application: the Plan runs tab's query.
  // The tab does not wait for it: until it is read, or when it never was,
  // the count is not said. A failed refresh keeps the last read, like the
  // Plan runs tab.
  const { planRuns } = useFetchPlanRuns(undefined, { applicationId });
  const planRunsTabSearch = new URLSearchParams(location.search);
  planRunsTabSearch.set("tab", "plan-runs");
  const planRunsTabTo: LinkTarget = {
    to: { pathname: location.pathname, search: `?${planRunsTabSearch}` },
    state: location.state,
  };

  const resolveRequest = useResolveApplicationMigrationRequestMutation(
    // The toast names what was decided, which only the caller knows.
    () => undefined,
    (error: AxiosError) =>
      pushNotification({
        title: getAxiosErrorMessage(error),
        variant: "danger",
      })
  );
  // The decision moves only this application's own run. In a run on several
  // the toast names the application: "{stage} approved for {application}",
  // "{stage} rejected for {application}". In a run on one it is the whole
  // run: "{stage} approved", "{run} rejected". A failure is reported by the
  // mutation.
  const decide =
    (decision: "approve" | "reject") => async (stageRun: StageRun) => {
      await resolveRequest.mutateAsync({ applicationId, decision });
      const values = { stage: stageRun.name, application: application.name };
      const oneOfSeveral = (planRun?.applications.length ?? 0) > 1;
      pushNotification({
        title:
          decision === "approve"
            ? t(
                oneOfSeveral
                  ? "agentic.planRun.stageApprovedForApplication"
                  : "agentic.planRun.stageApproved",
                values
              )
            : oneOfSeveral
              ? t("agentic.execution.stageRejectedForApplication", values)
              : t("agentic.execution.runRejected", {
                  run: planRun?.name ?? migration.planRun?.name,
                }),
        variant: "success",
      });
    };
  const runMigrationPlan = useRunMigrationPlanLauncher({
    applications: [{ id: applicationId, name: application.name }],
    migrations,
    rerunOf:
      (migration.runPhase ?? planRun?.status) === "Failed"
        ? planRun
        : undefined,
    linkCrumbs,
  });
  const openRunMigrationPlan =
    runMigrationPlan.open != null
      ? () => runMigrationPlan.open?.(undefined)
      : undefined;

  if (isLoading || isLoadingRun) {
    return <AppPlaceholder />;
  }

  if (fetchError != null && lastUpdatedAt == null) {
    return (
      <AgenticFetchError error={fetchError} onRetry={() => void refetch()} />
    );
  }
  // A failed refresh keeps the migration read before, under this alert.
  const staleAlert = fetchError != null && (
    <AgenticFetchAlert
      title={t("agentic.fetchError.staleTitle")}
      error={fetchError}
      onRetry={() => void refetch()}
    />
  );

  // The stage this application's run is starting (its agent run waits for
  // its sandbox or its Agent) is the current stage the inventory and the
  // run name: its row says so, with the controller's reason, as the stage
  // page does.
  const tableStages = migrationStages.map((stage, index) => {
    if (
      runEnded ||
      stage.phase !== "Pending" ||
      stage.stageName !== migration.currentStage ||
      stage.summary
    ) {
      return stage;
    }
    const reason = applicationStageAgentRun(
      stage,
      index,
      planRun,
      agentRuns,
      applicationId
    )?.waitingReason;
    return {
      ...stage,
      summary:
        reason != null
          ? t("agentic.stageRun.agentStartingReason", { reason })
          : t("agentic.stageRun.agentStarting"),
    };
  });

  const archetypes = application.archetypes ?? [];
  const latestRun = (
    stagesTable: React.ReactNode,
    description?: React.ReactNode
  ) => (
    <LatestPlanRun
      migration={migration}
      planRun={planRun}
      applicationId={applicationId}
      runCount={planRuns.length}
      planRunsTabTo={planRunsTabTo}
      linkTo={linkTo}
      description={description}
    >
      {stagesTable}
    </LatestPlanRun>
  );

  if (!migration.configured) {
    return (
      <DetailSections>
        {staleAlert}
        <MigrationFacts
          migration={migration}
          archetypes={archetypes}
          linkTo={linkTo}
        />
        <NoMigrationPlan
          migration={migration}
          archetype={shownPath(migration)?.archetype ?? archetypes[0]}
          linkTo={linkTo}
        />
        {/* A run that used a plan chosen at launch is still shown. */}
        {migration.planRun != null &&
          latestRun(
            tableStages.length > 0 && (
              <ApplicationStagesTable
                stages={tableStages}
                runEnded={runEnded}
              />
            )
          )}
      </DetailSections>
    );
  }

  const status = getMigrationDisplayStatus(migration);
  const failedStage = migrationStages.find((stage) => stage.phase === "Failed");
  // The run as this application lives it: another application's failure or
  // decision is not this application's.
  const ownRun =
    planRun != null
      ? planRunForApplication(planRun, applicationId, migration)
      : undefined;
  const attention = ownRun != null ? getStageAttention(ownRun) : undefined;
  // The alert shows the failure's summary, so the Stages table leaves it out.
  const alertShowsFailure = attention?.kind === "failed";
  const stages =
    alertShowsFailure && failedStage != null
      ? tableStages.map((stage, index) =>
          migrationStages[index] === failedStage
            ? { ...stage, summary: undefined }
            : stage
        )
      : tableStages;
  const hasRun = migration.planRun != null;
  const cannotStart =
    !hasRun &&
    (migration.preflight === "blocked" ||
      migration.preflight === "reviewRequired") &&
    !!migration.preflightReason;

  // Only an alert with something to say takes a place in the section stack.
  const alert =
    ownRun != null && attention != null ? (
      <StageAttentionAlert
        surface="application"
        planRun={ownRun}
        reviewStageTo={(stageRun) =>
          stageRunTo(ownRun.id, stageRun.stageId, applicationId, linkTo)
        }
        onApprove={canDecide ? decide("approve") : undefined}
        onReject={canDecide ? decide("reject") : undefined}
        isDeciding={resolveRequest.isPending}
        // A decision takes the alert's buttons away: the Latest plan run
        // heading takes focus, so the keyboard user keeps their place.
        onDecided={() =>
          document.getElementById(LATEST_PLAN_RUN_HEADING_ID)?.focus()
        }
        onRunMigrationPlan={openRunMigrationPlan}
        // Without a reason of its stage, the alert gives its run's own.
        failureDetails={
          failedStage?.summary || failedStage?.evidence?.length
            ? failedStage
            : undefined
        }
        restartBlockedReason={
          !isPreflightReady(migration) ? migration.preflightReason : undefined
        }
        planRunTo={linkTo(planRunPath(ownRun.id))}
      />
    ) : migration.planRun != null &&
      runError != null &&
      (status === "actionRequired" || status === "failed") ? (
      // What the run needs cannot be shown without the run: send the user there.
      <RunUnavailableAlert to={linkTo(planRunPath(migration.planRun.id))} />
    ) : cannotStart ? (
      <Alert
        variant="warning"
        isInline
        component="h2"
        title={t("agentic.execution.cannotStartTitle")}
      >
        {t("agentic.execution.cannotStartBody", {
          reason: migration.preflightReason,
        })}
      </Alert>
    ) : null;

  return (
    <>
      <DetailSections>
        {staleAlert}
        {alert}
        <MigrationFacts
          migration={migration}
          archetypes={archetypes}
          linkTo={linkTo}
        />
        {latestRun(
          hasRun && stages.length > 0 ? (
            <ApplicationStagesTable stages={stages} runEnded={runEnded} />
          ) : status === "preflightReady" && openRunMigrationPlan != null ? (
            <SectionEmpty
              action={
                <Button variant="link" isInline onClick={openRunMigrationPlan}>
                  {t("agentic.execution.startMigration")}
                </Button>
              }
            >
              {t("agentic.execution.noRunYet")}
            </SectionEmpty>
          ) : (
            <SectionEmpty>
              {t("agentic.execution.stagesAppearHere")}
            </SectionEmpty>
          ),
          latestRunPlanNote(migration, linkTo)
        )}
        {migration.result && <CommitsSection result={migration.result} />}
      </DetailSections>

      {runMigrationPlan.modal}
    </>
  );
};
