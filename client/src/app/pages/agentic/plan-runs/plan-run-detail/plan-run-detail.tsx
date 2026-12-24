import * as React from "react";
import { flushSync } from "react-dom";
import { useTranslation } from "react-i18next";
import { useNavigate, useParams } from "react-router";
import { ButtonVariant, PageSection, Truncate } from "@patternfly/react-core";

import { DevPaths } from "@app/Paths";
import { StageRun, getStageAttention, isTerminalRunPhase } from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { useHasSomeScopes } from "@app/auth";
import { ConfirmDialog } from "@app/components/ConfirmDialog";
import { NotificationsContext } from "@app/components/NotificationsContext";
import { PageHeader } from "@app/components/PageHeader";
import { AgenticFetchAlert } from "@app/components/agentic-fetch-error";
import {
  DetailTabPanel,
  DetailTabs,
  EntityDetailActions,
  EntityDetailLoading,
  EntityDetailUnavailable,
} from "@app/components/entity-detail/entity-detail";
import { useUrlTab } from "@app/hooks/useUrlTab";
import { useRunAgainBlockedReason } from "@app/pages/applications/application-detail/components/run-offer";
import {
  useDeletePlanRunsMutation,
  useFetchPlanRun,
} from "@app/queries/agentic";
import {
  agenticWorkflowRunsCreateScopes,
  agenticWorkflowRunsDeleteScopes,
} from "@app/scopes";
import { getAxiosErrorMessage } from "@app/utils/utils";

import { DetailSection } from "../../components/detail-section";
import { isNeverStarted, isNotStarted } from "../../components/plan-run-rows";
import { PlanRunStagesTable } from "../../components/plan-run-stages-table";
import {
  runAgainOptions,
  useRunMigrationPlanDialog,
} from "../../components/run-migration-plan/run-migration-plan-dialog";
import {
  LiveApprovalStagesAlert,
  StageAttentionAlert,
  useLiveApprovalStages,
} from "../../components/stage-attention-alert";
import { reviewStagePath, stageRunPath } from "../../paths";
import {
  PlanRunFacts,
  planRunStarted,
  planRunStatusLineDetail,
} from "../components/plan-run-summary";
import { useRunOutcome } from "../components/run-outcome";
import {
  RunPageAlerts,
  RunPageBody,
  RunStatusLine,
} from "../components/run-page-layout";
import { RunSkillsTable } from "../components/run-skills-table";
import { useApproveStage } from "../components/use-approve-stage";
import { useCancelPlanRun } from "../components/use-cancel-plan-run";

const PLAN_RUN_TABS = ["details", "skills"] as const;
type PlanRunTab = (typeof PLAN_RUN_TABS)[number];
const TAB_PREFIX = "plan-run-detail";

const TAB_TITLE_KEYS: Record<PlanRunTab, string> = {
  details: "agentic.planRun.tabDetails",
  skills: "agentic.planRun.tabSkills",
};

const shownTabs = (): readonly PlanRunTab[] =>
  PLAN_RUN_TABS.filter((tab) => tab !== "skills" || capabilities.runSkills);

const PlanRunDetail: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { pushNotification } = React.useContext(NotificationsContext);
  const { planRunName = "" } = useParams<"planRunName">();

  const canManageRun = useHasSomeScopes(agenticWorkflowRunsCreateScopes);
  const canDeleteRun = useHasSomeScopes(agenticWorkflowRunsDeleteScopes);
  const {
    planRun,
    agentRuns,
    agentRunsLoading,
    skillsLoading,
    agentRunsFetchError,
    isLoading,
    fetchError,
    isNotFound,
    refetch,
  } = useFetchPlanRun(planRunName);
  const { approve, reject, isApproving } = useApproveStage(planRun);
  const liveStages = useLiveApprovalStages(planRun);
  // The alert goes after a decision, so focus moves to the new status.
  const statusLineRef = React.useRef<HTMLDivElement>(null);
  const [isDeleteOpen, setDeleteOpen] = React.useState(false);
  const tabs = shownTabs();
  const [activeTab, setActiveTab] = useUrlTab(tabs, "details");

  const runMigrationPlan = useRunMigrationPlanDialog();
  const hasEnded = isTerminalRunPhase(planRun?.status);
  const outcome = useRunOutcome(planRun);
  const cancel = useCancelPlanRun(planRun, () =>
    statusLineRef.current?.focus()
  );
  const { mutate: deleteRun, isPending: isDeleting } =
    useDeletePlanRunsMutation(
      () => {
        pushNotification({
          title: t("agentic.planRunsTable.deleted", { count: 1 }),
          variant: "success",
        });
        // Leave first: a page that still shows the run would read it again.
        flushSync(() => navigate(DevPaths.planRuns));
      },
      (error) => {
        setDeleteOpen(false);
        pushNotification({
          title: t("agentic.planRunsTable.noneDeleted"),
          message: getAxiosErrorMessage(error),
          variant: "danger",
        });
      }
    );
  const runAgainBlockedReason = useRunAgainBlockedReason(
    planRun?.application?.id,
    runMigrationPlan.open != null && hasEnded
  );
  const runAgain =
    runMigrationPlan.open != null && hasEnded && planRun != null
      ? () =>
          runMigrationPlan.open?.(
            planRun.application != null ? [planRun.application] : undefined,
            runAgainOptions([planRun])
          )
      : undefined;

  // The run was deleted since it was read. The page stays while the
  // Run migration plan dialog is open, so that nothing typed is lost.
  const isDeleted = isNotFound && runMigrationPlan.modal == null && !isDeleting;
  const title = isDeleted ? undefined : planRun?.name;
  const breadcrumbs = [
    { title: t("sidebar.planRuns"), path: DevPaths.planRuns },
    { title: title ?? t("agentic.entity.planRun") },
  ];

  if (planRun == null || title == null) {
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

  const stageTo = (stageRun: StageRun) =>
    stageRunPath(planRun.name, stageRun.stageId);
  // The alert already says where the run waits or why it failed.
  const attention = getStageAttention(planRun);
  const details = (
    <RunPageBody>
      <PlanRunFacts run={planRun} context="run" branchUrl={outcome.branchUrl} />
      <DetailSection title={t("terms.stages")}>
        <PlanRunStagesTable
          planRun={planRun}
          agentRuns={{
            agentRuns,
            isLoading: agentRunsLoading,
            isUnavailable: agentRunsFetchError != null,
          }}
        />
      </DetailSection>
    </RunPageBody>
  );

  return (
    <>
      <PageSection hasBodyWrapper={false}>
        <PageHeader
          title={t("agentic.planRun.detailTitle", { name: title })}
          breadcrumbs={breadcrumbs}
          description={
            <RunStatusLine
              status={planRun.status}
              focusRef={statusLineRef}
              details={[
                attention != null
                  ? undefined
                  : planRunStatusLineDetail(t, planRun),
                // A held run neither advances nor ends, so the reason replaces
                // the start time.
                planRun.heldReason != null &&
                !isTerminalRunPhase(planRun.status) ? (
                  <Truncate
                    content={t("agentic.common.heldReason", {
                      reason: planRun.heldReason,
                    })}
                  />
                ) : planRun.waitingReason != null ? (
                  <Truncate
                    content={t("agentic.common.waitingToStartReason", {
                      reason: planRun.waitingReason,
                    })}
                  />
                ) : (
                  planRunStarted(t, planRun)
                ),
              ]}
            />
          }
          btnActions={
            <EntityDetailActions
              items={[
                ...(runAgain != null
                  ? [
                      {
                        key: "run-again",
                        label: t("actions.runAgain"),
                        onClick: runAgain,
                        disabledReason: runAgainBlockedReason,
                      },
                    ]
                  : []),
                ...(cancel.action != null ? [cancel.action] : []),
              ]}
              onDelete={canDeleteRun ? () => setDeleteOpen(true) : undefined}
              // Where a run can be canceled, a started run is canceled before
              // it is deleted.
              deleteDisabledReason={
                cancel.action != null && !isNotStarted(planRun)
                  ? t("agentic.planRun.deleteCancelFirst")
                  : undefined
              }
            />
          }
        />
      </PageSection>

      <RunPageAlerts>
        {/* A failed refresh keeps the run on the page, under the alert. */}
        {fetchError != null && (
          <AgenticFetchAlert
            key="stale"
            title={t("agentic.fetchError.staleTitle")}
            error={fetchError}
            onRetry={() => void refetch()}
          />
        )}
        {attention != null && (
          <StageAttentionAlert
            key="attention"
            attention={attention}
            planRun={planRun}
            reviewStageTo={(stageRun) =>
              reviewStagePath(planRun.name, stageRun)
            }
            onApprove={canManageRun ? approve : undefined}
            onReject={canManageRun ? reject : undefined}
            isDeciding={isApproving}
            onDecided={() => statusLineRef.current?.focus()}
            onRunMigrationPlan={runAgain}
            restartBlockedReason={runAgainBlockedReason}
            failureDetails={outcome.failureDetails}
          />
        )}
        {liveStages.length > 0 && (
          <LiveApprovalStagesAlert
            key="live-stages"
            stageRuns={liveStages}
            stageTo={stageTo}
          />
        )}
      </RunPageAlerts>

      {tabs.length > 1 ? (
        <>
          <DetailTabs
            prefix={TAB_PREFIX}
            activeKey={activeTab}
            onSelect={setActiveTab}
            ariaLabel={t("agentic.planRun.tabsLabel")}
            tabs={tabs.map((key) => ({ key, title: t(TAB_TITLE_KEYS[key]) }))}
          />
          {/* Only the open tab renders. */}
          <DetailTabPanel
            prefix={TAB_PREFIX}
            eventKey="details"
            activeKey={activeTab}
          >
            {details}
          </DetailTabPanel>
          <DetailTabPanel
            prefix={TAB_PREFIX}
            eventKey="skills"
            activeKey={activeTab}
          >
            <RunPageBody>
              <RunSkillsTable planRun={planRun} isLoading={skillsLoading} />
            </RunPageBody>
          </DetailTabPanel>
        </>
      ) : (
        details
      )}

      {cancel.modal}
      <ConfirmDialog
        isOpen={isDeleteOpen}
        title={t("agentic.planRun.deleteTitle")}
        titleIconVariant="warning"
        // A run that never started pushed no commits to keep.
        message={
          <>
            {!hasEnded &&
              `${t("agentic.planRunsTable.deleteStops", { count: 1 })} `}
            {isNeverStarted(planRun)
              ? t("agentic.stageAttention.cannotBeUndone")
              : t("agentic.planRun.deleteBody")}
          </>
        }
        confirmBtnLabel={t("actions.delete")}
        confirmBtnVariant={ButtonVariant.danger}
        cancelBtnLabel={t("actions.cancel")}
        inProgress={isDeleting}
        onCancel={() => setDeleteOpen(false)}
        onClose={() => setDeleteOpen(false)}
        onConfirm={() => deleteRun([planRun.name])}
      />
      {runMigrationPlan.modal}
    </>
  );
};

export default PlanRunDetail;
