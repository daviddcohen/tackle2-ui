import * as React from "react";
import { useTranslation } from "react-i18next";
import { EmptyState, Spinner } from "@patternfly/react-core";

import {
  RunStatus,
  StageAgentRun,
  StageRun,
  TranscriptEntry,
  isTerminalRunPhase,
} from "@app/agentic";

import { AgentRunResource } from "../../components/agent-run/agent-run-resource";
import { FullHeightView } from "../../components/agent-run/full-height-view";
import { AgentRunLogs } from "../../components/agent-run/logs/agent-run-logs";
import { AgentRunTranscript } from "../../components/agent-run/transcript/agent-run-transcript";
import { SectionEmpty } from "../../components/detail-section";
import {
  LoadErrorAlert,
  useLoadErrorRetry,
} from "../../components/load-error-alert";

import { useLogsFocus } from "./use-logs-focus";

interface AgentRunViewProps {
  status: RunStatus;
  runEnded: boolean;
  agentNeverStarted?: boolean;
  agentRun?: StageAgentRun;
  isLoading: boolean;
  retry: ReturnType<typeof useLoadErrorRetry>;
  notStartedMessage: string;
  children: (shown: StageAgentRun) => React.ReactNode;
}

const NotStarted: React.FC<{ message: string }> = ({ message }) => (
  <EmptyState variant="xs" headingLevel="h2" titleText={message} />
);

/**
 * The controller creates the agent run a moment after its stage starts, so a
 * stage that can still run waits for it.
 */
const AgentRunView: React.FC<AgentRunViewProps> = ({
  status,
  runEnded,
  agentNeverStarted,
  agentRun,
  isLoading,
  retry,
  notStartedMessage,
  children,
}) => {
  const { t } = useTranslation();
  if (agentRun != null) {
    return <FullHeightView>{children(agentRun)}</FullHeightView>;
  }
  if (status === "Pending") {
    return (
      <NotStarted
        message={
          runEnded ? t("agentic.stageRun.agentNeverStarted") : notStartedMessage
        }
      />
    );
  }
  if (retry != null) {
    return (
      <LoadErrorAlert
        {...retry}
        isLiveRegion
        titleHeadingLevel="h2"
        title={t("agentic.stageRun.viewErrorTitle")}
        retryFailedTitle={t("agentic.stageRun.viewStillErrorTitle")}
      />
    );
  }
  if (isLoading) {
    return <Spinner size="lg" aria-label={t("agentic.stageRun.loadingView")} />;
  }
  // The controller can delete an agent run some time after it ended.
  if (isTerminalRunPhase(status)) {
    return (
      <NotStarted
        message={
          agentNeverStarted
            ? t("agentic.stageRun.agentNeverStarted")
            : t("agentic.common.unavailable")
        }
      />
    );
  }
  return <SectionEmpty>{t("agentic.stageRun.waitingForAgent")}</SectionEmpty>;
};

export type AgentRunTab = "transcript" | "logs" | "yaml";

const NOT_STARTED_KEYS: Record<AgentRunTab, string> = {
  transcript: "agentic.stageRun.transcriptNotStarted",
  logs: "agentic.stageRun.logsNotStarted",
  yaml: "agentic.stageRun.yamlNotStarted",
};

export const StageAgentRunTab: React.FC<{
  tab: AgentRunTab;
  /** Takes focus after a retry that worked, because the button is gone. */
  panelId: string;
  stageRun: StageRun;
  agentRun?: StageAgentRun;
  phase: RunStatus;
  runEnded: boolean;
  isLoading: boolean;
  fetchError: unknown;
  refetch: () => Promise<{ isError: boolean }>;
  logsFocus: ReturnType<typeof useLogsFocus>;
  liveTranscript: readonly TranscriptEntry[];
  isLiveAttached: boolean;
}> = ({
  tab,
  panelId,
  stageRun,
  agentRun,
  phase,
  runEnded,
  isLoading,
  fetchError,
  refetch,
  logsFocus,
  liveTranscript,
  isLiveAttached,
}) => {
  const { t } = useTranslation();
  const retry = useLoadErrorRetry(fetchError, refetch, () =>
    document.getElementById(panelId)?.focus()
  );
  return (
    <AgentRunView
      status={phase}
      runEnded={runEnded}
      agentNeverStarted={stageRun.agentNeverStarted}
      agentRun={agentRun}
      isLoading={isLoading}
      retry={retry}
      notStartedMessage={t(NOT_STARTED_KEYS[tab])}
    >
      {(shown) =>
        tab === "transcript" ? (
          <AgentRunTranscript
            // Another agent run must not keep this one's open entries or scroll
            // position.
            key={shown.name}
            agentRun={shown}
            agentName={stageRun.agent.name}
            messages={shown.liveMessages}
            phase={shown.phase}
            onViewLogs={logsFocus.viewLogs}
            liveEntries={liveTranscript}
            isLiveAttached={isLiveAttached}
          />
        ) : tab === "logs" ? (
          <AgentRunLogs
            agentRun={shown}
            phase={shown.phase}
            focusRequest={logsFocus.focusRequest}
            onFocused={logsFocus.onFocused}
          />
        ) : (
          <AgentRunResource agentRun={shown} phase={shown.phase} />
        )
      }
    </AgentRunView>
  );
};
