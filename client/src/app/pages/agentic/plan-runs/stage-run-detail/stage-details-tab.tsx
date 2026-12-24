import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, generatePath } from "react-router";
import { Content, ExpandableSection } from "@patternfly/react-core";

import { DevPaths } from "@app/Paths";
import {
  PlanRun,
  PlanStage,
  RunStatus,
  StageAgentRun,
  StageRun,
  getOrderedStageRuns,
  stageRunDurationSeconds,
} from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { EmptyTextMessage } from "@app/components/EmptyTextMessage";
import { formatTableDate } from "@app/utils/utils";

import {
  DetailFacts,
  DetailFactsProps,
  DetailSection,
} from "../../components/detail-section";
import { DurationValue } from "../../components/duration-value";
import { RunPageBody } from "../components/run-page-layout";
import { StageCommits } from "../components/stage-commits";

import { AgentRunFacts } from "./agent-run-facts";

export interface StageDetailsTabProps {
  planRun: PlanRun;
  stageRun: StageRun;
  stage: PlanStage;
  agentRun?: StageAgentRun;
  phase: RunStatus;
  heldReason?: string;
  isLoading: boolean;
  isUnavailable: boolean;
}

export const StageDetailsTab: React.FC<StageDetailsTabProps> = ({
  planRun,
  stageRun,
  stage,
  agentRun,
  phase,
  heldReason,
  isLoading,
  isUnavailable,
}) => {
  const { t } = useTranslation();
  // A pending agent run is already starting.
  const isStarted = phase !== "Pending" || agentRun != null;
  // With live approvals the agent asks before each action and nothing records
  // the answers, so a gated stage always shows its approval mode.
  const isGateAhead =
    stageRun.status === "AwaitingApproval" ||
    (stage.requiresApproval &&
      (stageRun.status !== "Succeeded" || capabilities.liveApprovals));
  // A stage canceled while it waited for approval keeps its agent's outcome, so
  // its approval says that the run was canceled.
  const isCanceledAtApproval =
    !capabilities.liveApprovals &&
    planRun.status === "Canceled" &&
    stage.requiresApproval &&
    stageRun.approvedAt == null &&
    getOrderedStageRuns(planRun)
      .filter(({ startedAt }) => startedAt != null)
      .at(-1)?.stageId === stageRun.stageId;
  const facts: DetailFactsProps["facts"] = [
    [
      t("terms.agent"),
      <Link
        key="agent"
        to={generatePath(DevPaths.agentDetails, { agentId: stage.agent.id })}
      >
        {stage.agent.name}
      </Link>,
    ],
    [
      t("terms.duration"),
      <DurationValue
        key="duration"
        seconds={stageRunDurationSeconds(stageRun)}
        phase={stageRun.status}
      />,
    ],
    [
      t("agentic.stageRun.approval"),
      stageRun.approvedAt != null ? (
        t("agentic.stageRun.approvedOn", {
          date: formatTableDate(new Date(stageRun.approvedAt)),
        })
      ) : isCanceledAtApproval ? (
        t("agentic.stageRun.approvalCanceled")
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
  const paragraphs = stage.instructions
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);

  return (
    <RunPageBody>
      <DetailFacts facts={facts} isTwoColumn />

      {isStarted && (
        <DetailSection
          title={t("agentic.stageRun.agentRunTitle")}
          description={
            phase === "Pending"
              ? agentRun?.waitingReason != null
                ? t("agentic.stageRun.agentStartingReason", {
                    reason: agentRun.waitingReason,
                  })
                : t("agentic.stageRun.agentStarting")
              : heldReason != null
                ? // The agent run still reads Running while it is held.
                  t("agentic.common.heldReason", {
                    reason: heldReason,
                  })
                : undefined
          }
        >
          <AgentRunFacts
            agentRun={agentRun}
            phase={phase}
            isLoading={isLoading}
            isUnavailable={isUnavailable}
          />
        </DetailSection>
      )}

      {paragraphs.length > 0 && (
        <DetailSection title={t("terms.instructions")}>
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

      {isStarted && <StageCommits stageRun={stageRun} phase={phase} />}
    </RunPageBody>
  );
};
