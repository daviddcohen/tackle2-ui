import * as React from "react";
import { useTranslation } from "react-i18next";
import { Skeleton } from "@patternfly/react-core";
import textStyles from "@patternfly/react-styles/css/utilities/Text/text";

import { RunStatus, StageAgentRun } from "@app/agentic";
import { EmptyTextMessage } from "@app/components/EmptyTextMessage";

import { ContextUsage } from "../../components/agent-run/context-usage";
import { runPushFact } from "../../components/agent-run/run-push-fact";
import { runVerificationFact } from "../../components/agent-run/run-verification-fact";
import {
  formatCost,
  formatTokenCounts,
  hasNoUsageYet,
} from "../../components/agent-run/usage-format";
import { DetailFacts, DetailFactsProps } from "../../components/detail-section";

export interface AgentRunFactsProps {
  agentRun?: StageAgentRun;
  phase: RunStatus;
  isLoading: boolean;
  isUnavailable: boolean;
}

/** A value that the run does not report says so, and never reads 0. */
export const AgentRunFacts: React.FC<AgentRunFactsProps> = ({
  agentRun,
  phase,
  isLoading,
  isUnavailable,
}) => {
  const { t } = useTranslation();
  const usage = agentRun?.usage;
  // The agent run of a running stage may not be listed yet.
  const isWaiting = phase === "Pending" || hasNoUsageYet(phase, usage);
  const value = (
    shown: React.ReactNode | undefined,
    isUsageReading = false
  ): React.ReactNode => {
    if (isLoading) {
      return (
        <Skeleton
          fontSize="sm"
          width="8ch"
          screenreaderText={t("agentic.stageRun.loadingValue")}
        />
      );
    }
    if (shown != null) return shown;
    if (isUnavailable && agentRun == null) {
      return <EmptyTextMessage message={t("agentic.common.unavailable")} />;
    }
    if (isUsageReading && isWaiting) {
      return (
        <EmptyTextMessage message={t("agentic.agentRun.notReportedYet")} />
      );
    }
    return (
      <EmptyTextMessage message={t("agentic.agentRun.context.notReported")} />
    );
  };
  const facts: DetailFactsProps["facts"] = [
    ...(agentRun?.verification != null
      ? [runVerificationFact(t, agentRun.verification)]
      : []),
    ...(agentRun?.push != null ? [runPushFact(t, agentRun.push)] : []),
    [
      t("agentic.stageRun.modelId"),
      value(
        usage?.model != null ? (
          <span className={textStyles.fontFamilyMonospace}>{usage.model}</span>
        ) : undefined
      ),
    ],
    [
      t("agentic.stageRun.pod"),
      value(
        agentRun?.podName != null ? (
          <span className={textStyles.fontFamilyMonospace}>
            {agentRun.podName}
          </span>
        ) : undefined
      ),
    ],
    [
      t("agentic.stageRun.turns"),
      value(
        usage?.turnsUsed == null
          ? undefined
          : // The harness's closing prompts can take the count past the maximum.
            usage.maxTurns != null && usage.turnsUsed <= usage.maxTurns
            ? t("agentic.stageRun.turnsOfMax", {
                used: usage.turnsUsed,
                max: usage.maxTurns,
              })
            : String(usage.turnsUsed),
        true
      ),
    ],
    [
      t("agentic.stageRun.compactions"),
      value(
        usage?.compactions == null ? undefined : usage.compactions > 0 ? (
          String(usage.compactions)
        ) : (
          <EmptyTextMessage message={t("terms.none")} />
        ),
        true
      ),
    ],
    [t("agentic.stageRun.tokens"), value(formatTokenCounts(usage, t), true)],
    [
      t("agentic.stageRun.cost"),
      value(
        usage?.cost != null
          ? formatCost(usage.cost, usage.currency)
          : undefined,
        true
      ),
    ],
    [
      t("agentic.agentRun.context.title"),
      <ContextUsage
        key="context"
        phase={phase}
        usage={usage}
        isLoading={isLoading}
        isUnavailable={isUnavailable && agentRun == null}
      />,
    ],
  ];
  return <DetailFacts facts={facts} isTwoColumn />;
};
