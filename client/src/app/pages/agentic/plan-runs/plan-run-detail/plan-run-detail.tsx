import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, generatePath, useNavigate, useParams } from "react-router-dom";
import { PageSection } from "@patternfly/react-core";
import textStyles from "@patternfly/react-styles/css/utilities/Text/text";

import { DevPaths } from "@app/Paths";
import {
  PlanRun,
  getStageAttention,
  isTerminalRunPhase,
  planRunDurationSeconds,
  stageAgentRunsOf,
  stageAttentionApplications,
  stageFailureApplication,
} from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { useHasSomeScopes } from "@app/auth";
import { EmptyTextMessage } from "@app/components/EmptyTextMessage";
import { PageHeader } from "@app/components/PageHeader";
import { AgenticFetchAlert } from "@app/components/agentic-fetch-error";
import {
  EntityDetailActions,
  EntityDetailLoading,
  EntityDetailUnavailable,
} from "@app/components/entity-detail/entity-detail";
import {
  APPLICATION_PARAM,
  breadcrumbTo,
  useBreadcrumbs,
} from "@app/hooks/useBreadcrumbs";
import {
  useDeletePlanRunMutation,
  useFetchPlanRun,
  useFetchPlanRunAgentRuns,
} from "@app/queries/agentic";
import {
  agenticWorkflowRunsCreateScopes,
  agenticWorkflowRunsDeleteScopes,
} from "@app/scopes";

import {
  DetailFacts,
  DetailSection,
  LinkLabels,
} from "../../components/detail-section";
import { DurationValue } from "../../components/duration-value";
import { PlanRunStagesTable } from "../../components/plan-run-stages-table";
import { useRunMigrationPlanLauncher } from "../../components/run-migration-plan/run-migration-plan-launcher";
import {
  LiveApprovalStagesAlert,
  StageAttentionAlert,
  useLiveApprovalStages,
} from "../../components/stage-attention-alert";
import {
  EVERY_STAGE_COLLAPSE_AFTER,
  StageSkillsTable,
} from "../../components/stage-skills-table";
import { useDeleteWithConfirm } from "../../components/use-delete-with-confirm";
import { RunPageBody } from "../components/run-page-layout";
import { useApproveStage } from "../components/use-approve-stage";

import { ApplicationsOnProfiles } from "./applications-on-profiles";
import { PlanRunStatusLine } from "./plan-run-status-line";

const PlanRunDetail: React.FC = () => {
  const { t } = useTranslation();
  const { runId = "" } = useParams<"runId">();

  const canManageRun = useHasSomeScopes(agenticWorkflowRunsCreateScopes);

  const { planRun, isLoading, fetchError, isNotFound, refetch } =
    useFetchPlanRun(runId);
  const {
    agentRuns,
    isLoading: isLoadingAgentRuns,
    fetchError: agentRunsError,
  } = useFetchPlanRunAgentRuns(runId, planRun?.status);

  const { approve, isApproving } = useApproveStage(runId);
  // Live approvals happen on the stage page only: point to the stages that
  // ask for them now.
  const liveStages = useLiveApprovalStages(planRun);
  // After a decision the alert goes: focus moves to the new status.
  const statusLineRef = React.useRef<HTMLDivElement>(null);

  const { breadcrumbs, linkCrumbs: runChildCrumbs } = useBreadcrumbs(
    planRun?.name ?? t("agentic.entity.planRun"),
    [{ title: t("sidebar.planRuns"), path: DevPaths.planRuns }]
  );

  // The run's own exclusions: a fact, and the label of their rows. Every
  // other excluded row of the snapshot is the plan's.
  const runExcluded = planRun?.excludedSkills ?? [];
  const runExcludedIds = new Set(runExcluded.map((skill) => skill.id));

  const runMigrationPlan = useRunMigrationPlanLauncher({
    rerunOf: planRun,
    linkCrumbs: runChildCrumbs,
  });

  // A run that never started holds its applications until it does: it can
  // be deleted, as nothing ran.
  const canDeleteRuns = useHasSomeScopes(agenticWorkflowRunsDeleteScopes);
  const navigate = useNavigate();
  const { requestDelete, deleteDialog } = useDeleteWithConfirm<PlanRun>({
    useDeleteMutation: useDeletePlanRunMutation,
    title: t("agentic.planRun.deleteTitle"),
    message: (item) =>
      t("agentic.planRun.deleteDescription", { run: item.name }),
    deletedMessage: t("agentic.planRun.deleted"),
    onDeleted: () => navigate(DevPaths.planRuns),
  });

  if (!planRun) {
    if (isLoading) {
      return <EntityDetailLoading breadcrumbs={breadcrumbs} />;
    }
    return (
      <EntityDetailUnavailable
        breadcrumbs={breadcrumbs}
        isNotFound={isNotFound || fetchError == null}
        notFoundTitle={t("agentic.planRun.notFoundTitle")}
        notFoundBody={t("agentic.planRun.notFoundBody")}
        backLabel={t("agentic.planRun.backToPlanRuns")}
        backPath={DevPaths.planRuns}
        error={fetchError}
        onRetry={() => void refetch()}
      />
    );
  }

  const duration = planRunDurationSeconds(planRun);
  // A started stage whose commits are not reported leaves the count unknown.
  const commitCount = planRun.stageRuns.some(
    (stageRun) => stageRun.status !== "Pending" && stageRun.commits == null
  )
    ? undefined
    : planRun.stageRuns.reduce(
        (count, stageRun) => count + (stageRun.commits?.length ?? 0),
        0
      );
  const runLink = (pathname: string, search = "") =>
    breadcrumbTo(pathname, search, runChildCrumbs);
  const applicationLink = (applicationId: number) =>
    runLink(
      generatePath(DevPaths.applicationDetails, {
        applicationId: String(applicationId),
      })
    );
  // In a run on several applications, the applications whose part of the
  // stage that needs attention waits or failed, an application whose agent
  // run is gone included: the alert names them and "Review stage" opens the
  // first one's.
  const attentionStage = getStageAttention(planRun);
  const attentionApplications =
    planRun.applications.length > 1 &&
    attentionStage != null &&
    attentionStage.kind !== "pending" &&
    attentionStage.stageRun != null
      ? stageAttentionApplications(
          stageAgentRunsOf(agentRuns, attentionStage.stageRun.stageId),
          attentionStage.stageRun,
          planRun.applications
        )
      : [];
  // Failed for several: the alert names them all; the reason shown is the
  // first failed agent run's, so it says whose, and "Review stage" opens
  // that one.
  const failedStageRun =
    attentionStage?.kind === "failed" ? attentionStage.stageRun : undefined;
  const failureApplication =
    failedStageRun != null
      ? stageFailureApplication(
          stageAgentRunsOf(agentRuns, failedStageRun.stageId),
          failedStageRun.output,
          attentionApplications
        )
      : undefined;
  const reviewApplication = failureApplication ?? attentionApplications[0];
  const facts: [string, React.ReactNode][] = [
    [
      t("agentic.entity.migrationPlan"),
      <Link
        key="plan"
        {...runLink(
          generatePath(DevPaths.migrationPlanDetails, {
            planId: planRun.planId,
          })
        )}
      >
        {planRun.planName}
      </Link>,
    ],
    [
      t("agentic.planRun.applications"),
      planRun.applications.length === 0 ? (
        <EmptyTextMessage message={t("terms.none")} />
      ) : planRun.targetProfiles != null ? (
        <ApplicationsOnProfiles
          key="applications"
          planRun={planRun}
          targetProfiles={planRun.targetProfiles}
          applicationTo={applicationLink}
          linkTo={(pathname) => runLink(pathname)}
        />
      ) : (
        <LinkLabels
          items={planRun.applications.map((application) => ({
            id: application.id,
            name: application.name,
            to: applicationLink(application.id),
          }))}
        />
      ),
    ],
    [
      t("terms.targetBranch"),
      <span key="branch" className={textStyles.fontFamilyMonospace}>
        {planRun.targetBranch}
      </span>,
    ],
    // Only with a snapshot: without one the server does not say what the
    // run left out (Skills by stage reads "Unavailable" or is left out).
    ...(planRun.skills != null
      ? [
          [
            t("agentic.runSkills.excludedForRun"),
            runExcluded.length > 0 ? (
              <LinkLabels
                key="excluded"
                items={runExcluded.map((skill) => ({
                  id: skill.id,
                  name: skill.name,
                  to: runLink(
                    generatePath(DevPaths.skillDetails, {
                      skillId: skill.id,
                    })
                  ),
                }))}
              />
            ) : (
              <EmptyTextMessage key="excluded" message={t("terms.none")} />
            ),
          ] as [string, React.ReactNode],
        ]
      : []),
    [
      t("agentic.planRun.duration"),
      <DurationValue
        key="duration"
        seconds={duration}
        phase={planRun.status}
      />,
    ],
    // Without run results no run reports its commits: the fact is hidden,
    // as the stage page's Commits section is.
    ...(capabilities.runResults
      ? [
          [
            t("agentic.planRun.commits"),
            commitCount == null ? (
              <EmptyTextMessage message={t("agentic.common.unavailable")} />
            ) : commitCount > 0 ? (
              commitCount
            ) : (
              <EmptyTextMessage message={t("terms.none")} />
            ),
          ] as [string, React.ReactNode],
        ]
      : []),
  ];

  return (
    <>
      <PageSection hasBodyWrapper={false}>
        <PageHeader
          title={planRun.name}
          breadcrumbs={breadcrumbs}
          description={
            <PlanRunStatusLine planRun={planRun} focusRef={statusLineRef} />
          }
          btnActions={
            canDeleteRuns && planRun.notStarted ? (
              <EntityDetailActions onDelete={() => requestDelete(planRun)} />
            ) : undefined
          }
        />
      </PageSection>

      <RunPageBody>
        {/* A failed refresh keeps the run read before, under the alert;
            polling goes on and catches up once the Hub answers. */}
        {fetchError != null && (
          <AgenticFetchAlert
            title={t("agentic.fetchError.staleTitle")}
            error={fetchError}
            onRetry={() => void refetch()}
          />
        )}
        {attentionStage != null && (
          <StageAttentionAlert
            surface="run"
            planRun={planRun}
            applicationName={
              attentionApplications.length === 1
                ? attentionApplications[0].name
                : undefined
            }
            failureApplicationName={failureApplication?.name}
            failedApplicationNames={
              failedStageRun != null
                ? attentionApplications.map(({ name }) => name)
                : undefined
            }
            reviewStageTo={(stageRun) => {
              const search = new URLSearchParams();
              // A failure is read in the saved log, where the server
              // reports logs; without them the stage opens on Details.
              if (stageRun.status === "Failed" && capabilities.agentRunLogs) {
                search.set("tab", "logs");
              }
              if (reviewApplication != null) {
                search.set(APPLICATION_PARAM, String(reviewApplication.id));
              }
              const query = search.toString();
              return runLink(
                generatePath(DevPaths.stageRunDetails, {
                  runId: planRun.id,
                  stageId: stageRun.stageId,
                }),
                query !== "" ? `?${query}` : ""
              );
            }}
            onApprove={canManageRun ? approve : undefined}
            isDeciding={isApproving}
            onDecided={() => statusLineRef.current?.focus()}
            onRunMigrationPlan={
              runMigrationPlan.open != null
                ? () => runMigrationPlan.open?.(undefined)
                : undefined
            }
          />
        )}
        {liveStages.length > 0 && (
          <LiveApprovalStagesAlert
            stageRuns={liveStages}
            stageTo={(stageRun) =>
              runLink(
                generatePath(DevPaths.stageRunDetails, {
                  runId: planRun.id,
                  stageId: stageRun.stageId,
                })
              )
            }
          />
        )}

        <DetailFacts facts={facts} isTwoColumn />

        <DetailSection title={t("agentic.planRun.stages")}>
          <PlanRunStagesTable
            stageRuns={planRun.stageRuns}
            runId={planRun.id}
            runEnded={isTerminalRunPhase(planRun.status)}
            linkTo={runLink}
            agentRuns={{
              agentRuns,
              isLoading: isLoadingAgentRuns,
              isUnavailable: agentRunsError != null && agentRuns.length === 0,
              applicationCount: planRun.applications.length,
            }}
          />
        </DetailSection>

        {/* The run's snapshot, rendered as given: undefined is not
            reported, never "no skills". Left out on a server that reports
            no run's skills. */}
        {capabilities.runSkills && (
          <DetailSection
            title={t("agentic.stageSkills.title")}
            description={
              // Not reported: "Unavailable" and its reason say it all.
              planRun.skills == null
                ? undefined
                : planRun.applications.length > 1
                  ? `${t("agentic.planRun.skillsByStageDescription")} ${t(
                      "agentic.stageSkills.everyStagePerApplication"
                    )}`
                  : t("agentic.planRun.skillsByStageDescription")
            }
          >
            <StageSkillsTable
              skills={planRun.skills}
              context="run"
              linkTo={runLink}
              // Many applications: their Every stage groups start collapsed,
              // the stages stay open.
              defaultExpanded={
                planRun.applications.length > EVERY_STAGE_COLLAPSE_AFTER
                  ? "stages"
                  : "all"
              }
              // Who left each excluded row out: the run, or its plan.
              excludedLabel={({ skill }) => ({
                text: runExcludedIds.has(skill.id)
                  ? t("agentic.runSkills.excludedForRun")
                  : t("agentic.runSkills.excludedByPlan"),
              })}
              unavailableText={t("agentic.planRun.skillsUnavailable")}
              aria-label={t("agentic.stageSkills.title")}
            />
          </DetailSection>
        )}
      </RunPageBody>

      {runMigrationPlan.modal}
      {deleteDialog}
    </>
  );
};

export default PlanRunDetail;
