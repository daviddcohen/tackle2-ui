import * as React from "react";
import { Trans, useTranslation } from "react-i18next";
import { Link, generatePath, useParams } from "react-router-dom";
import {
  PageSection,
  Stack,
  StackItem,
  Tab,
  TabTitleText,
  Tabs,
} from "@patternfly/react-core";

import { DevPaths } from "@app/Paths";
import { getOrderedStageRuns, getStageDefinition } from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { useHasSomeScopes } from "@app/auth";
import { PageHeader } from "@app/components/PageHeader";
import { AgenticFetchAlert } from "@app/components/agentic-fetch-error";
import {
  DetailTabPanel,
  EntityDetailLoading,
  EntityDetailUnavailable,
} from "@app/components/entity-detail/entity-detail";
import { breadcrumbTo, useBreadcrumbs } from "@app/hooks/useBreadcrumbs";
import { tabPanelId, useUrlTab } from "@app/hooks/useUrlTab";
import { useFetchPlanRun } from "@app/queries/agentic";
import { agenticWorkflowRunsCreateScopes } from "@app/scopes";
import { formatDate } from "@app/utils/utils";

import { useRunMigrationPlanLauncher } from "../../components/run-migration-plan/run-migration-plan-launcher";
import {
  LiveApprovalStagesAlert,
  LiveQuestionAlert,
  LiveSessionAlert,
  StageAttentionAlert,
  useLiveApprovalStages,
} from "../../components/stage-attention-alert";
import {
  RunStatusLine,
  StageApplicationRow,
} from "../components/run-page-layout";
import { useApproveStage } from "../components/use-approve-stage";

import { AgentRunTab, StageAgentRunTab } from "./agent-run-view";
import { StageDetailsTab } from "./stage-details-tab";
import { useLogsFocus } from "./use-logs-focus";
import { shownRunOf, useStageAgentRun } from "./use-stage-agent-run";
import { useStageAttention } from "./use-stage-attention";

const STAGE_TABS = ["details", "transcript", "logs", "yaml"] as const;
type StageTab = (typeof STAGE_TABS)[number];
const TAB_PREFIX = "stage-run-detail";
const panelId = (tab: StageTab) => tabPanelId(TAB_PREFIX, tab);

const TAB_TITLE_KEYS: Record<StageTab, string> = {
  details: "agentic.stageRun.tabDetails",
  transcript: "agentic.stageRun.tabTranscript",
  logs: "agentic.stageRun.tabLogs",
  yaml: "agentic.stageRun.tabYaml",
};
/**
 * The tabs this server can fill: Details and YAML always; Transcript and
 * Logs only where the server reports them.
 */
const shownTabs = (): StageTab[] =>
  STAGE_TABS.filter(
    (tab) =>
      (tab !== "transcript" || capabilities.agentRunTranscript) &&
      (tab !== "logs" || capabilities.agentRunLogs)
  );

const StageRunDetail: React.FC = () => {
  const { t } = useTranslation();
  const { runId = "", stageId = "" } = useParams<"runId" | "stageId">();

  const canManageRun = useHasSomeScopes(agenticWorkflowRunsCreateScopes);

  const { planRun, isLoading, fetchError, isNotFound, refetch } =
    useFetchPlanRun(runId);
  // The stage definition comes from the run's snapshot, not the current Plan.
  const stageRun = planRun?.stageRuns.find((sr) => sr.stageId === stageId);
  const selection = useStageAgentRun({ runId, stageId, planRun, stageRun });

  const tabs = shownTabs();
  const [activeTab, setActiveTab] = useUrlTab<StageTab>(tabs, "details");
  const logsFocus = useLogsFocus({
    isLogsShown: tabs.includes("logs"),
    activeTab,
    setActiveTab,
    logsPanelId: panelId("logs"),
    hasAgentRun: selection.agentRun != null,
    stageStatus: stageRun?.status,
  });

  // Every application's agent run of the stage asks on its own: the page
  // attaches to each, whichever application it shows.
  const {
    approve,
    isApproving,
    permissionRequest,
    liveSessions,
    liveQuestion,
  } = useApproveStage(runId, {
    stageRun,
    agentRuns: selection.agentRuns,
    isSeveral: selection.isSeveral,
    refetchAgentRuns: selection.refetch,
  });
  // Other stages of the run that ask for approval now, on their own pages.
  const liveStages = useLiveApprovalStages(planRun, stageId);
  const onApprove =
    canManageRun || permissionRequest != null ? approve : undefined;
  // After a decision the alert goes: focus moves to the new status.
  const statusLineRef = React.useRef<HTMLDivElement>(null);
  const onDecided = () => statusLineRef.current?.focus();

  // The run itself is missing: the page is the run's not found.
  const isRunMissing =
    planRun == null && !isLoading && (isNotFound || fetchError == null);
  const stage = stageRun ? getStageDefinition(stageRun) : undefined;
  const { breadcrumbs, linkCrumbs: stageChildCrumbs } = useBreadcrumbs(
    isRunMissing
      ? t("agentic.entity.planRun")
      : (stage?.name ?? t("agentic.entity.stage")),
    [
      { title: t("sidebar.planRuns"), path: DevPaths.planRuns },
      // While the run loads or fails, its crumb is the noun.
      ...(isRunMissing
        ? []
        : [
            {
              title: planRun?.name ?? t("agentic.entity.planRun"),
              path: generatePath(DevPaths.planRunDetails, { runId }),
            },
          ]),
    ]
  );

  const runMigrationPlan = useRunMigrationPlanLauncher({
    rerunOf: planRun,
    linkCrumbs: stageChildCrumbs,
  });
  const attention = useStageAttention({
    planRun,
    stageRun,
    selection,
    canApprove: onApprove != null,
    canRunMigrationPlan: runMigrationPlan.open != null,
    permissionRequest,
  });

  if (!planRun || !stageRun || !stage) {
    if (planRun == null && isLoading) {
      return <EntityDetailLoading breadcrumbs={breadcrumbs} />;
    }
    if (planRun == null) {
      // A missing run is the run's not found; any other failure is the
      // error branch under the full trail.
      return (
        <EntityDetailUnavailable
          breadcrumbs={breadcrumbs}
          isNotFound={isRunMissing}
          notFoundTitle={t("agentic.planRun.notFoundTitle")}
          notFoundBody={t("agentic.planRun.notFoundBody")}
          backLabel={t("agentic.planRun.backToPlanRuns")}
          backPath={DevPaths.planRuns}
          error={fetchError}
          onRetry={() => void refetch()}
        />
      );
    }
    // A missing stage of a known run goes back to that run.
    return (
      <EntityDetailUnavailable
        breadcrumbs={breadcrumbs}
        isNotFound
        notFoundTitle={t("agentic.stageRun.notFoundTitle")}
        notFoundBody={t("agentic.stageRun.notFoundBody")}
        backLabel={t("agentic.stageRun.backToRun", { run: planRun.name })}
        backPath={generatePath(DevPaths.planRunDetails, { runId })}
      />
    );
  }

  const linkTo = (pathname: string, search = "") =>
    breadcrumbTo(pathname, search, stageChildCrumbs);
  const shown = shownRunOf(
    stageRun,
    selection.isSeveral ? selection.agentRun : undefined,
    selection.ownPart
  );
  // Once the selected application's run has ended, a stage (or its part)
  // that never ran reads "Not run" rather than Pending.
  const { runEnded } = selection;
  const ordered = getOrderedStageRuns(planRun);
  const position = {
    position: ordered.findIndex((s) => s.stageId === stageRun.stageId) + 1,
    total: ordered.length,
    run: planRun.name,
  };
  // The way back to the run, also on a trail that does not pass through it
  // (Agents > agent > stage).
  const runLink = (
    <Link
      {...linkTo(generatePath(DevPaths.planRunDetails, { runId: planRun.id }))}
    />
  );
  const decision = {
    onApprove,
    isDeciding: isApproving,
    onDecided,
    onRunMigrationPlan:
      runMigrationPlan.open != null
        ? () => runMigrationPlan.open?.(undefined)
        : undefined,
    permissionRequest,
    // Another application's request: "Show {application}" selects it.
    showApplication: attention.showRequester,
    // In a run on several applications, a failure reads the shown
    // application's own reason, never another application's: its agent
    // run's, or its own run's when the agent run is gone.
    failureDetails: !selection.isSeveral
      ? undefined
      : selection.agentRun?.phase === "Failed"
        ? { summary: selection.agentRun.failureReason }
        : selection.agentRun == null && selection.ownPart?.status === "Failed"
          ? { summary: selection.ownPart.failureReason }
          : undefined,
  };
  // Transcript, Logs and YAML open with the alert of a stage that waits for
  // this user's decision, in its own section above the view, without "View
  // logs": those tabs already show the agent run.
  const viewAlert = attention.offersDecision && (
    <StageAttentionAlert
      surface="stage"
      planRun={planRun}
      stageRun={stageRun}
      attention={attention.attention}
      applicationName={attention.attentionName}
      {...decision}
      wrapper={(alert) => (
        <PageSection hasBodyWrapper={false}>{alert}</PageSection>
      )}
    />
  );
  // While the page cannot approve some of the agents' live requests, an
  // agent's question is held, or another stage asks for approval on its own
  // page, every tab says so in the attention area.
  const liveNotices = [
    ...liveSessions.map((notice) => (
      <LiveSessionAlert
        key={`session-${notice.problem}`}
        notice={notice}
        onLeave={onDecided}
      />
    )),
    ...(liveQuestion != null
      ? [
          <LiveQuestionAlert
            key="question"
            applicationName={liveQuestion.applicationName}
          />,
        ]
      : []),
    ...(liveStages.length > 0
      ? [
          <LiveApprovalStagesAlert
            key="stages"
            stageRuns={liveStages}
            stageTo={(other) =>
              linkTo(
                generatePath(DevPaths.stageRunDetails, {
                  runId: planRun.id,
                  stageId: other.stageId,
                })
              )
            }
          />,
        ]
      : []),
  ];
  return (
    <>
      <PageSection hasBodyWrapper={false}>
        <PageHeader
          title={stage.name}
          breadcrumbs={breadcrumbs}
          description={
            <>
              {/* The scope (the applications) reads before the status. */}
              <StageApplicationRow
                applications={planRun.applications}
                runId={planRun.id}
                linkCrumbs={stageChildCrumbs}
                selection={{
                  selectedId: selection.selectedId,
                  onSelect: selection.select,
                  statuses: selection.applicationStatuses,
                  toggleRef: attention.toggleRef,
                }}
              />
              <RunStatusLine
                status={shown.status}
                runEnded={runEnded}
                focusRef={statusLineRef}
              >
                {selection.heldReason != null ? (
                  // A held run says why, as on the plan run page.
                  <Trans
                    i18nKey="agentic.stageRun.statusLineHeld"
                    values={{
                      ...position,
                      held: t("agentic.common.heldReason", {
                        reason: selection.heldReason,
                      }),
                    }}
                    components={{ runLink }}
                  />
                ) : shown.startedAt ? (
                  <Trans
                    i18nKey="agentic.stageRun.statusLineStarted"
                    values={{
                      ...position,
                      started: formatDate(new Date(shown.startedAt)),
                    }}
                    components={{ runLink }}
                  />
                ) : (
                  <Trans
                    i18nKey="agentic.stageRun.statusLine"
                    values={position}
                    components={{ runLink }}
                  />
                )}
              </RunStatusLine>
            </>
          }
        />
      </PageSection>

      {/* A failed refresh of the run keeps what was read, under the alert,
          on every tab. */}
      {fetchError != null && (
        <PageSection hasBodyWrapper={false}>
          <AgenticFetchAlert
            title={t("agentic.fetchError.staleTitle")}
            error={fetchError}
            onRetry={() => void refetch()}
          />
        </PageSection>
      )}

      <PageSection hasBodyWrapper={false} type="tabs">
        <Tabs
          activeKey={activeTab}
          onSelect={(_event, key) => setActiveTab(key)}
          tabListAriaLabel={t("agentic.stageRun.tabsLabel")}
        >
          {tabs.map((tab) => (
            <Tab
              key={tab}
              eventKey={tab}
              id={panelId(tab)}
              tabContentId={panelId(tab)}
              title={<TabTitleText>{t(TAB_TITLE_KEYS[tab])}</TabTitleText>}
            />
          ))}
        </Tabs>
      </PageSection>

      {/* Only the open tab renders, so only its queries load and poll. */}
      <DetailTabPanel
        prefix={TAB_PREFIX}
        eventKey="details"
        activeKey={activeTab}
      >
        <StageDetailsTab
          planRun={planRun}
          stageRun={stageRun}
          stage={stage}
          linkTo={linkTo}
          selection={selection}
          shown={shown}
          attention={attention}
          liveNotice={liveNotices.length > 0 ? liveNotices : undefined}
          decision={{
            ...decision,
            viewLogsTo: logsFocus.viewLogsTo,
            onViewLogs: logsFocus.onViewLogs,
          }}
        />
      </DetailTabPanel>

      {/* The transcript, the log and the YAML fill the rest of the page,
          like Task details. Their content never gets shorter than 480 px at
          the default font size; loading and empty states keep their size. */}
      {tabs
        .filter((tab): tab is AgentRunTab => tab !== "details")
        .map((tab) => (
          <DetailTabPanel
            key={tab}
            prefix={TAB_PREFIX}
            eventKey={tab}
            activeKey={activeTab}
            isFilled
          >
            {liveNotices.length > 0 && (
              <PageSection hasBodyWrapper={false}>
                <Stack hasGutter>
                  {liveNotices.map((notice) => (
                    <StackItem key={notice.key}>{notice}</StackItem>
                  ))}
                </Stack>
              </PageSection>
            )}
            {viewAlert}
            <PageSection hasBodyWrapper={false} isFilled>
              <StageAgentRunTab
                tab={tab}
                stageRun={stageRun}
                selection={selection}
                logsFocus={logsFocus}
              />
            </PageSection>
          </DetailTabPanel>
        ))}

      {runMigrationPlan.modal}
    </>
  );
};

export default StageRunDetail;
