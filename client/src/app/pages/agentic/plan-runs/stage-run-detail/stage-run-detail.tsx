import * as React from "react";
import { Trans, useTranslation } from "react-i18next";
import { useParams } from "react-router";
import { PageSection, Truncate } from "@patternfly/react-core";

import { DevPaths } from "@app/Paths";
import {
  RunStatus,
  StageAttention,
  getOrderedStageRuns,
  getStageAttention,
  getStageDefinition,
  isTerminalRunPhase,
  planRunStage,
} from "@app/agentic";
import { withLiveUsage } from "@app/agentic/adapters";
import { capabilities } from "@app/agentic/capabilities";
import { useHasSomeScopes } from "@app/auth";
import { PageHeader } from "@app/components/PageHeader";
import { AgenticFetchAlert } from "@app/components/agentic-fetch-error";
import {
  DetailTabPanel,
  DetailTabs,
  EntityDetailActions,
  EntityDetailLoading,
  EntityDetailUnavailable,
} from "@app/components/entity-detail/entity-detail";
import { tabPanelId, useUrlTab } from "@app/hooks/useUrlTab";
import { useRunAgainBlockedReason } from "@app/pages/applications/application-detail/components/run-offer";
import { applicationDetailsPath } from "@app/pages/applications/paths";
import { useFetchPlanRun } from "@app/queries/agentic";
import { agenticAcpScopes, agenticWorkflowRunsCreateScopes } from "@app/scopes";
import { formatTableDate } from "@app/utils/utils";

import { hasAgentRun } from "../../components/plan-run-stages-table";
import {
  runAgainOptions,
  useRunMigrationPlanDialog,
} from "../../components/run-migration-plan/run-migration-plan-dialog";
import {
  LiveApprovalStagesAlert,
  LiveSessionAlert,
  StageAttentionAlert,
  useLiveApprovalStages,
} from "../../components/stage-attention-alert";
import { TransLink } from "../../components/trans-text";
import { planRunPath, stageRunPath } from "../../paths";
import { useRunOutcome } from "../components/run-outcome";
import {
  RunPageAlerts,
  RunPageBody,
  RunStatusLine,
} from "../components/run-page-layout";
import { RunSkillsTable } from "../components/run-skills-table";
import { useApproveStage } from "../components/use-approve-stage";
import { useCancelPlanRun } from "../components/use-cancel-plan-run";

import { AgentRunTab, StageAgentRunTab } from "./agent-run-view";
import { StageDetailsTab } from "./stage-details-tab";
import { QuestionDraft, StageQuestionAlert } from "./stage-question-alert";
import { useLiveSession } from "./use-live-session";
import { useLogsFocus } from "./use-logs-focus";

const STAGE_TABS = ["details", "skills", "transcript", "logs", "yaml"] as const;
type StageTab = (typeof STAGE_TABS)[number];
const TAB_PREFIX = "stage-run-detail";

const TAB_TITLE_KEYS: Record<StageTab, string> = {
  details: "agentic.stageRun.tabDetails",
  skills: "agentic.stageRun.tabSkills",
  transcript: "agentic.stageRun.tabTranscript",
  logs: "agentic.stageRun.tabLogs",
  yaml: "agentic.stageRun.tabYaml",
};
const shownTabs = (isLiveTranscript: boolean): StageTab[] =>
  STAGE_TABS.filter(
    (tab) =>
      (tab !== "skills" || capabilities.runSkills) &&
      (tab !== "transcript" ||
        capabilities.agentRunTranscript ||
        isLiveTranscript) &&
      (tab !== "logs" || capabilities.agentRunLogs)
  );

const StageRunDetail: React.FC = () => {
  const { t } = useTranslation();
  const { planRunName = "", stageId = "" } = useParams<
    "planRunName" | "stageId"
  >();

  const canManageRun = useHasSomeScopes(agenticWorkflowRunsCreateScopes);
  const canAttach = useHasSomeScopes(agenticAcpScopes);

  const {
    planRun,
    agentRuns,
    agentRunsLoading,
    agentRunsFetchError,
    refetchAgentRuns,
    skillsLoading,
    isLoading,
    fetchError,
    isNotFound,
    refetch,
  } = useFetchPlanRun(planRunName);
  const stageRun = planRun?.stageRuns.find(
    (candidate) => candidate.stageId === stageId
  );
  const agentRun = agentRuns.find((run) => run.stageId === stageId);
  const phase: RunStatus = agentRun?.phase ?? stageRun?.status ?? "Pending";
  const runEnded = isTerminalRunPhase(planRun?.status);
  // The controller holds a run at its first stage that has not succeeded.
  const heldReason =
    planRun != null &&
    !runEnded &&
    !isTerminalRunPhase(phase) &&
    planRunStage(planRun)?.stageRun.stageId === stageId
      ? planRun.heldReason
      : undefined;

  const { approve, reject, isApproving } = useApproveStage(planRun);
  const {
    permissionRequest,
    approveRequest,
    denyRequest,
    liveSession,
    liveQuestion,
    answerQuestion,
    liveTranscript,
    liveUsage,
    isLiveAttached,
  } = useLiveSession({
    stageRun,
    agentRun,
    refetchAgentRun: refetchAgentRuns,
  });

  const [questionDrafts] = React.useState(
    () => new Map<string, QuestionDraft>()
  );

  // Without saved transcripts, the Transcript tab shows the live session. It
  // stays once shown, so that it does not go from under a reader when the run
  // ends.
  const stageKey = JSON.stringify([planRunName, stageId]);
  const [liveShownFor, setLiveShownFor] = React.useState<string>();
  const isStageLive =
    !capabilities.agentRunTranscript &&
    canAttach &&
    stageRun != null &&
    hasAgentRun(stageRun) &&
    !isTerminalRunPhase(stageRun.status) &&
    !isTerminalRunPhase(phase);
  if (isStageLive && liveShownFor !== stageKey) setLiveShownFor(stageKey);
  const isLiveTranscript =
    isStageLive || liveShownFor === stageKey || liveTranscript.length > 0;

  const tabs = shownTabs(isLiveTranscript);
  const [activeTab, setActiveTab] = useUrlTab<StageTab>(tabs, "details");
  const logsFocus = useLogsFocus({
    isLogsShown: tabs.includes("logs"),
    activeTab,
    setActiveTab,
    logsPanelId: tabPanelId(TAB_PREFIX, "logs"),
    hasAgentRun: agentRun != null,
    stageStatus: stageRun?.status,
  });

  const liveStages = useLiveApprovalStages(planRun, stageId);
  // While a live request shows, the decision is on that request.
  const onApprove = approveRequest ?? (canManageRun ? approve : undefined);
  const onReject =
    permissionRequest != null ? denyRequest : canManageRun ? reject : undefined;
  // The alert goes after a decision, so focus moves to the new status.
  const statusLineRef = React.useRef<HTMLDivElement>(null);
  const onDecided = () => statusLineRef.current?.focus();

  const runMigrationPlan = useRunMigrationPlanDialog();
  // The run was deleted since it was read. The page stays while the
  // Run migration plan dialog or an answer is open, so that nothing typed is
  // lost.
  const isDeleted =
    isNotFound &&
    runMigrationPlan.modal == null &&
    !(liveQuestion != null && questionDrafts.has(liveQuestion.id));
  const stage =
    stageRun && !isDeleted ? getStageDefinition(stageRun) : undefined;
  const runTitle = isDeleted ? undefined : planRun?.name;
  const runPath = planRunPath(planRunName);
  const breadcrumbs = [
    { title: t("sidebar.planRuns"), path: DevPaths.planRuns },
    { title: runTitle ?? t("agentic.entity.planRun"), path: runPath },
    { title: stage?.name ?? t("terms.stage") },
  ];

  // A stage can read Failed before its run has ended.
  const runAgainBlockedReason = useRunAgainBlockedReason(
    planRun?.application?.id,
    runMigrationPlan.open != null && stageRun?.status === "Failed"
  );
  const cancel = useCancelPlanRun(planRun, onDecided);
  const { failureDetails } = useRunOutcome(planRun);

  if (!planRun || !stageRun || !stage || !runTitle) {
    if (planRun == null && isLoading) {
      return <EntityDetailLoading breadcrumbs={breadcrumbs} />;
    }
    if (runTitle == null) {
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
    return (
      <EntityDetailUnavailable
        breadcrumbs={breadcrumbs}
        isNotFound
        notFoundTitle={t("agentic.stageRun.notFoundTitle")}
        notFoundBody={t("agentic.stageRun.notFoundBody")}
        backLabel={t("agentic.stageRun.backToRun", { run: runTitle })}
        backPath={runPath}
      />
    );
  }

  const attention: StageAttention | undefined =
    permissionRequest != null
      ? { kind: "approval", stageRun }
      : getStageAttention(planRun, stageRun, {
          stageApproval: capabilities.stageApproval,
        });
  const ordered = getOrderedStageRuns(planRun);
  const position = {
    position: ordered.findIndex((s) => s.stageId === stageRun.stageId) + 1,
    total: ordered.length,
  };
  return (
    <>
      <PageSection hasBodyWrapper={false}>
        <PageHeader
          title={stage.name}
          breadcrumbs={breadcrumbs}
          description={
            <RunStatusLine
              status={stageRun.status}
              runEnded={runEnded}
              focusRef={statusLineRef}
              details={[
                t("agentic.stageRun.position", position),
                planRun.application != null ? (
                  <Trans
                    i18nKey="agentic.stageRun.application"
                    components={{
                      nameLink: (
                        <TransLink
                          to={applicationDetailsPath(planRun.application.id)}
                          text={planRun.application.name}
                        />
                      ),
                    }}
                  />
                ) : undefined,
                heldReason != null ? (
                  <Truncate
                    content={t("agentic.common.heldReason", {
                      reason: heldReason,
                    })}
                  />
                ) : attention?.kind === "pending" ? (
                  t(attention.key, attention.values)
                ) : stageRun.startedAt ? (
                  t("agentic.planRun.startedAt", {
                    started: formatTableDate(new Date(stageRun.startedAt)),
                  })
                ) : undefined,
              ]}
            />
          }
          btnActions={
            <EntityDetailActions
              items={cancel.action != null ? [cancel.action] : []}
            />
          }
        />
      </PageSection>

      <RunPageAlerts>
        {fetchError != null && (
          <AgenticFetchAlert
            key="stale"
            title={t("agentic.fetchError.staleTitle")}
            error={fetchError}
            onRetry={() => void refetch()}
          />
        )}
        {liveSession != null && (
          <LiveSessionAlert
            key={`session-${liveSession.problem}`}
            notice={liveSession}
            onLeave={onDecided}
          />
        )}
        {liveQuestion != null && (
          <StageQuestionAlert
            key={liveQuestion.id}
            question={liveQuestion}
            drafts={questionDrafts}
            onAnswer={answerQuestion}
            onLeave={onDecided}
          />
        )}
        {liveStages.length > 0 && (
          <LiveApprovalStagesAlert
            key="stages"
            stageRuns={liveStages}
            stageTo={(other) => stageRunPath(planRun.name, other.stageId)}
          />
        )}
        {attention != null && attention.kind !== "pending" && (
          <StageAttentionAlert
            key="attention"
            attention={attention}
            planRun={planRun}
            // On the Logs tab the log is already in view. The Transcript tab
            // links to it when there is no transcript.
            viewLogsTo={
              activeTab === "logs" || activeTab === "transcript"
                ? undefined
                : logsFocus.viewLogsTo
            }
            onViewLogs={logsFocus.onViewLogs}
            onApprove={onApprove}
            onReject={onReject}
            isDeciding={isApproving}
            onDecided={onDecided}
            onRunMigrationPlan={
              runMigrationPlan.open != null
                ? () =>
                    runMigrationPlan.open?.(
                      planRun.application != null
                        ? [planRun.application]
                        : undefined,
                      runAgainOptions([planRun])
                    )
                : undefined
            }
            restartBlockedReason={runAgainBlockedReason}
            permissionRequest={permissionRequest}
            failureDetails={failureDetails}
          />
        )}
      </RunPageAlerts>

      <DetailTabs
        prefix={TAB_PREFIX}
        activeKey={activeTab}
        onSelect={setActiveTab}
        ariaLabel={t("agentic.stageRun.tabsLabel")}
        tabs={tabs.map((key) => ({ key, title: t(TAB_TITLE_KEYS[key]) }))}
      />

      {/* Only the open tab renders, so only its queries poll. */}
      <DetailTabPanel
        prefix={TAB_PREFIX}
        eventKey="details"
        activeKey={activeTab}
      >
        <StageDetailsTab
          planRun={planRun}
          stageRun={stageRun}
          stage={stage}
          agentRun={withLiveUsage(agentRun, liveUsage)}
          phase={phase}
          heldReason={heldReason}
          isLoading={agentRunsLoading}
          isUnavailable={agentRunsFetchError != null}
        />
      </DetailTabPanel>

      {tabs.includes("skills") && (
        <DetailTabPanel
          prefix={TAB_PREFIX}
          eventKey="skills"
          activeKey={activeTab}
        >
          <RunPageBody>
            <RunSkillsTable
              planRun={planRun}
              stageId={stageRun.stageId}
              isLoading={skillsLoading}
            />
          </RunPageBody>
        </DetailTabPanel>
      )}

      {/* The transcript, the log and the YAML fill the rest of the page. */}
      {tabs
        .filter(
          (tab): tab is AgentRunTab => tab !== "details" && tab !== "skills"
        )
        .map((tab) => (
          <DetailTabPanel
            key={tab}
            prefix={TAB_PREFIX}
            eventKey={tab}
            activeKey={activeTab}
            isFilled
          >
            <PageSection hasBodyWrapper={false} isFilled>
              <StageAgentRunTab
                tab={tab}
                panelId={tabPanelId(TAB_PREFIX, tab)}
                stageRun={stageRun}
                agentRun={agentRun}
                phase={phase}
                runEnded={runEnded}
                isLoading={agentRunsLoading}
                fetchError={agentRunsFetchError}
                refetch={refetchAgentRuns}
                logsFocus={logsFocus}
                liveTranscript={liveTranscript}
                isLiveAttached={isLiveAttached}
              />
            </PageSection>
          </DetailTabPanel>
        ))}

      {runMigrationPlan.modal}
      {cancel.modal}
    </>
  );
};

export default StageRunDetail;
