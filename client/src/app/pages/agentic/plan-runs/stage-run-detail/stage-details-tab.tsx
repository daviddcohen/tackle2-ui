import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, generatePath } from "react-router-dom";
import { Content, ExpandableSection } from "@patternfly/react-core";

import { DevPaths } from "@app/Paths";
import { PlanRun, PlanStage, StageRun, isTerminalRunPhase } from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { EmptyTextMessage } from "@app/components/EmptyTextMessage";
import { LinkTarget } from "@app/hooks/useBreadcrumbs";
import { formatDate } from "@app/utils/utils";

import { UpdatedAgo } from "../../components/agent-run/live-status";
import {
  DetailFacts,
  DetailFactsProps,
  DetailSection,
} from "../../components/detail-section";
import { DurationValue } from "../../components/duration-value";
import { expandRowRanges } from "../../components/expand-row-ranges";
import {
  StageAttentionAlert,
  StageAttentionAlertProps,
} from "../../components/stage-attention-alert";
import { StageSkillsTable } from "../../components/stage-skills-table";
import { RunPageBody } from "../components/run-page-layout";
import { StageCommits } from "../components/stage-commits";

import { AgentRunFacts } from "./agent-run-facts";
import { StageAttentionPointer } from "./stage-attention-pointer";
import { ShownRun, StageAgentRunSelection } from "./use-stage-agent-run";
import { useStageAttention } from "./use-stage-attention";

export interface StageDetailsTabProps {
  planRun: PlanRun;
  stageRun: StageRun;
  stage: PlanStage;
  /** Builds a link with the stage page's trail. */
  linkTo: (pathname: string, search?: string) => LinkTarget;
  selection: StageAgentRunSelection;
  /** The status and duration the page shows for the selected application. */
  shown: ShownRun;
  attention: ReturnType<typeof useStageAttention>;
  /**
   * The live notices: a session the page cannot approve through, an agent's
   * question it cannot answer, and another stage that asks for approval.
   */
  liveNotice?: React.ReactNode;
  /** The decision alert's actions and its way into the Logs tab. */
  decision: Pick<
    StageAttentionAlertProps,
    | "viewLogsTo"
    | "onViewLogs"
    | "onApprove"
    | "isDeciding"
    | "onDecided"
    | "onRunMigrationPlan"
    | "permissionRequest"
    | "showApplication"
    | "failureDetails"
  >;
}

/**
 * The stage page's Details tab: the attention alert, the stage facts, the
 * agent run facts once the stage started, the instructions, the skills the
 * stage's agent gets and its commits.
 */
export const StageDetailsTab: React.FC<StageDetailsTabProps> = ({
  planRun,
  stageRun,
  stage,
  linkTo,
  selection,
  shown,
  attention: { attention, alertMode, attentionName, pointer },
  liveNotice,
  decision,
}) => {
  const { t } = useTranslation();
  // A Pending agent run is starting (its sandbox or its Agent is not ready).
  const isStarted = selection.phase !== "Pending" || selection.agentRun != null;
  // Until the application is chosen, a filter by it would keep every
  // application's Every stage group and every commit.
  const isChoosing = selection.isSeveral && selection.selectedId == null;
  // The approval gate is ahead of a gated stage until it succeeds, and of
  // any stage waiting for approval. A gated stage that succeeded without an
  // approval record (for example in an unattended run) says so, never "Not
  // required". With live approvals the agent asks before each action while
  // the stage runs, not after it, and nothing records the answers: a gated
  // stage reads its approval mode whatever its status.
  const isGateAhead =
    stageRun.status === "AwaitingApproval" ||
    (stage.requiresApproval &&
      (stageRun.status !== "Succeeded" || capabilities.liveApprovals));
  const facts: DetailFactsProps["facts"] = [
    [
      t("agentic.entity.agent"),
      <Link
        key="agent"
        {...linkTo(
          generatePath(DevPaths.agentDetails, { agentId: stage.agent.id })
        )}
      >
        {stage.agent.name}
      </Link>,
    ],
    [
      t("agentic.planRun.duration"),
      <DurationValue
        key="duration"
        seconds={shown.durationSeconds}
        phase={shown.status}
      />,
    ],
    [
      t("agentic.stageRun.approval"),
      stageRun.approvedAt != null ? (
        t("agentic.stageRun.approvedOn", {
          date: formatDate(new Date(stageRun.approvedAt)),
        })
      ) : isGateAhead ? (
        capabilities.liveApprovals ? (
          t("agentic.stageRun.approvalRequiredLive")
        ) : (
          t("agentic.stageRun.approvalRequired")
        )
      ) : stage.requiresApproval ? (
        <EmptyTextMessage message={t("agentic.stageRun.approvalNotRecorded")} />
      ) : (
        <EmptyTextMessage message={t("agentic.stageRun.approvalNotRequired")} />
      ),
    ],
  ];
  // Instructions are prose: one paragraph per blank-line-separated block.
  const paragraphs = stage.instructions
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);

  return (
    <RunPageBody>
      {liveNotice}
      {attention != null &&
        attention.kind !== "pending" &&
        (alertMode === "pointer" || alertMode === "plain") && (
          <StageAttentionPointer
            kind={attention.kind}
            stageName={stageRun.name}
            applicationName={attentionName}
            pointer={pointer}
          />
        )}
      {attention != null && alertMode === "decision" && (
        <StageAttentionAlert
          surface="stage"
          planRun={planRun}
          stageRun={stageRun}
          attention={attention}
          applicationName={attentionName}
          {...decision}
        />
      )}
      <DetailFacts facts={facts} isTwoColumn />

      {/* A Pending stage has no agent run yet, unless it is starting. */}
      {isStarted && (
        <DetailSection
          title={t("agentic.stageRun.agentRunTitle")}
          description={
            selection.phase === "Pending" ? (
              selection.agentRun?.waitingReason != null ? (
                t("agentic.stageRun.agentStartingReason", {
                  reason: selection.agentRun.waitingReason,
                })
              ) : (
                t("agentic.stageRun.agentStarting")
              )
            ) : selection.heldReason != null ? (
              // Held by its own Agent, the agent run reads Running.
              t("agentic.common.heldReason", {
                reason: selection.heldReason,
              })
            ) : selection.phase === "Running" ? (
              <>
                {t("agentic.agentRun.refreshesWhileRunning")}
                {selection.updatedAt != null && (
                  <>
                    {" "}
                    <UpdatedAgo updatedAt={selection.updatedAt} />
                  </>
                )}
              </>
            ) : undefined
          }
        >
          <AgentRunFacts
            agentRun={selection.agentRun}
            phase={selection.phase}
            isLoading={selection.isLoading}
            isUnavailable={selection.isUnavailable}
          />
        </DetailSection>
      )}

      {paragraphs.length > 0 && (
        <DetailSection title={t("agentic.stageRun.instructions")}>
          {/* Long instructions show their first lines; the
              toggle appears only when the text is cut. */}
          <ExpandableSection
            variant="truncate"
            truncateMaxLines={8}
            toggleTextCollapsed={t("terms.showMore")}
            toggleTextExpanded={t("terms.showLess")}
          >
            <Content>
              {paragraphs.map((paragraph, index) => (
                <Content component="p" key={index}>
                  {paragraph}
                </Content>
              ))}
            </Content>
          </ExpandableSection>
        </DetailSection>
      )}

      {/* What this stage's agent gets: its own group and the selected
          application's Every stage group, from the run's snapshot. Left
          out on a server that reports no run's skills. */}
      {capabilities.runSkills && (
        <DetailSection
          title={t("agentic.stageRun.skillsTitle")}
          headingId="stage-run-skills-heading"
          description={
            // Not reported: "Unavailable" and its reason say it all.
            planRun.skills == null
              ? undefined
              : isStarted
                ? t("agentic.stageRun.skillsDescriptionStarted")
                : isTerminalRunPhase(planRun.status)
                  ? // The run ended before this stage: it never will run.
                    t("agentic.stageRun.skillsDescriptionNotRun")
                  : t("agentic.stageRun.skillsDescriptionPending")
          }
        >
          <StageSkillsTable
            skills={planRun.skills}
            context="run"
            filter={{
              stageId: stageRun.stageId,
              applicationId: selection.selectedId,
            }}
            linkTo={linkTo}
            rowIndexOffset={expandRowRanges.stageRunSkills}
            isLoading={isChoosing}
            unavailableText={t("agentic.stageRun.skillsUnavailable")}
            aria-label={t("agentic.stageRun.skillsTitle")}
          />
        </DetailSection>
      )}

      {/* A pending stage has done nothing yet; its alert says when it starts. */}
      {isStarted && (
        <StageCommits
          stageRun={stageRun}
          applicationId={selection.selectedId}
          phase={selection.phase}
          isLoading={isChoosing}
        />
      )}
    </RunPageBody>
  );
};
