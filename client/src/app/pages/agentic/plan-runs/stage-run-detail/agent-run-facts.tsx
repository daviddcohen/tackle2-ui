import * as React from "react";
import { useTranslation } from "react-i18next";
import { Button, Popover, Skeleton } from "@patternfly/react-core";
import { RhUiQuestionMarkCircleIcon } from "@patternfly/react-icons";
import textStyles from "@patternfly/react-styles/css/utilities/Text/text";

import { RunStatus, StageAgentRun } from "@app/agentic";
import { EmptyTextMessage } from "@app/components/EmptyTextMessage";

import { ContextUsageValue } from "../../components/agent-run/context-usage";
import { runVerificationFact } from "../../components/agent-run/run-verification-fact";
import {
  formatCost,
  formatTokenCounts,
  hasNoUsageYet,
} from "../../components/agent-run/usage-format";
import { DetailFacts, DetailFactsProps } from "../../components/detail-section";

/**
 * How the agent run facts read while the runs load or could not be read,
 * and for a value the run does not report.
 */
export interface AgentRunFactsProps {
  agentRun?: StageAgentRun;
  /** The shown agent run's phase: a running one may not have reported usage yet. */
  phase: RunStatus;
  isLoading: boolean;
  /** The agent runs could not be read. */
  isUnavailable: boolean;
}

/**
 * The agent run facts of a started stage: once the agent run ended, the
 * verdict on the tree it pushed; then Model, Pod, Turns, Compactions,
 * Tokens and Cost, and last the context window with the same help as the
 * plan run's Stages table. A value the run does not report says so, never
 * 0 or a dash; a running stage that has not reported any usage yet says
 * "Not reported yet".
 */
export const AgentRunFacts: React.FC<AgentRunFactsProps> = ({
  agentRun,
  phase,
  isLoading,
  isUnavailable,
}) => {
  const { t } = useTranslation();
  const usage = agentRun?.usage;
  // A running stage whose agent run is not listed yet is waiting too, and
  // so is an agent run that is starting.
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
          : usage.maxTurns != null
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
      <ContextUsageValue
        key="context"
        phase={phase}
        usage={usage}
        isLoading={isLoading}
        isUnavailable={isUnavailable && agentRun == null}
      />,
      {
        termHelp: (
          <Popover
            aria-label={t("agentic.agentRun.context.title")}
            bodyContent={t("agentic.planRun.contextHelp")}
            closeBtnAriaLabel={t("actions.close")}
          >
            <Button
              variant="plain"
              hasNoPadding
              aria-label={t("agentic.planRun.contextHelpLabel")}
              icon={<RhUiQuestionMarkCircleIcon />}
            />
          </Popover>
        ),
      },
    ],
  ];
  return <DetailFacts facts={facts} isTwoColumn />;
};
