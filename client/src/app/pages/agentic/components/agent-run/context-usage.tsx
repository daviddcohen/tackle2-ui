import * as React from "react";
import { useTranslation } from "react-i18next";
import {
  Progress,
  ProgressVariant,
  Skeleton,
  Stack,
  StackItem,
} from "@patternfly/react-core";

import { AgentRunUsage, RunStatus } from "@app/agentic";
import { EmptyTextMessage } from "@app/components/EmptyTextMessage";

import {
  contextPercent,
  formatPercent,
  formatTokens,
  hasNoUsageYet,
  isContextNearlyFull,
} from "./usage-format";

export interface ContextUsageProps {
  phase: RunStatus;
  usage?: AgentRunUsage;
  isLoading?: boolean;
  isUnavailable?: boolean;
  /**
   * Set in a table cell, which shows only the bar and its percentage. Screen
   * readers get the stage's name with it.
   */
  stageName?: string;
}

/** "121K of 200K tokens (60%)", with the peak once the stage has stopped. */
const useContextLabel = () => {
  const { t } = useTranslation();
  return (usage: AgentRunUsage, percent: number, phase: RunStatus) => {
    const values = {
      used: formatTokens(usage.contextUsed ?? 0),
      size: formatTokens(usage.contextSize ?? 0),
      percent: formatPercent(percent),
    };
    // The peak matters only when it differs from the last value.
    const peak =
      usage.peakContextUsed != null
        ? formatTokens(usage.peakContextUsed)
        : undefined;
    return phase !== "Running" && peak != null && peak !== values.used
      ? t("agentic.agentRun.context.labelWithPeak", { ...values, peak })
      : t("agentic.agentRun.context.label", values);
  };
};

/** How full the context window of a stage's agent run is. */
export const ContextUsage: React.FC<ContextUsageProps> = ({
  phase,
  usage,
  isLoading,
  isUnavailable,
  stageName,
}) => {
  const { t } = useTranslation();
  const contextLabel = useContextLabel();
  if (phase === "Pending") return null;
  if (isLoading) {
    return (
      <Skeleton
        fontSize="sm"
        width={stageName == null ? "8ch" : undefined}
        screenreaderText={
          stageName == null
            ? t("agentic.stageRun.loadingValue")
            : t("agentic.agentRun.context.loading")
        }
      />
    );
  }

  const percent = contextPercent(usage);
  if (usage == null || percent == null) {
    let message = t("agentic.agentRun.context.notReported");
    if (isUnavailable) message = t("agentic.common.unavailable");
    else if (hasNoUsageYet(phase, usage)) {
      message = t("agentic.agentRun.notReportedYet");
    }
    return <EmptyTextMessage message={message} />;
  }

  const reading = contextLabel(usage, percent, phase);
  if (stageName != null) {
    // The warning variant has the icon of "Action required", which would
    // contradict the Running status of the row.
    return (
      <Progress
        size="sm"
        measureLocation="outside"
        value={percent}
        label={formatPercent(percent)}
        valueText={reading}
        aria-label={t("agentic.agentRun.context.cellLabel", {
          stage: stageName,
        })}
      />
    );
  }
  return (
    <Stack hasGutter>
      <StackItem>{reading}</StackItem>
      <StackItem>
        <Progress
          size="sm"
          measureLocation="none"
          value={percent}
          valueText={reading}
          variant={
            isContextNearlyFull(percent, phase)
              ? ProgressVariant.warning
              : undefined
          }
          aria-label={t("agentic.agentRun.context.title")}
        />
      </StackItem>
    </Stack>
  );
};
