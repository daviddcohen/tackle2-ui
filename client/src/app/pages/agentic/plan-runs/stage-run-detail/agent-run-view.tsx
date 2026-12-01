import * as React from "react";
import { useTranslation } from "react-i18next";
import {
  Alert,
  AlertActionLink,
  EmptyState,
  EmptyStateBody,
  Spinner,
  Stack,
  StackItem,
} from "@patternfly/react-core";

import {
  RunStatus,
  StageAgentRun,
  StageRun,
  isTerminalRunPhase,
} from "@app/agentic";

import { AgentRunResource } from "../../components/agent-run/agent-run-resource";
import { FullHeightView } from "../../components/agent-run/full-height-view";
import { LiveSentence } from "../../components/agent-run/live-status";
import { AgentRunLogs } from "../../components/agent-run/logs/agent-run-logs";
import { AgentRunTranscript } from "../../components/agent-run/transcript/agent-run-transcript";
import { SectionEmpty } from "../../components/detail-section";

import { useLogsFocus } from "./use-logs-focus";
import { StageAgentRunSelection } from "./use-stage-agent-run";

interface AgentRunViewProps {
  /** The shown application's status for the stage. */
  status: RunStatus;
  /** Its run has ended: a stage it has not started never runs. */
  runEnded: boolean;
  /** The shown agent run; undefined until it is listed. */
  agentRun?: StageAgentRun;
  isLoading: boolean;
  /** The agent runs could not be read. */
  isUnavailable: boolean;
  onRetry: () => void;
  /** When the agent runs were last read, for the live sentence. */
  updatedAt?: number;
  /** "Appears when this stage starts" for this view. */
  notStartedMessage: string;
  /** The view of the agent run, shown at its full height. */
  children: (shown: StageAgentRun) => React.ReactNode;
}

const NotStarted: React.FC<{ message: string }> = ({ message }) => (
  <EmptyState variant="xs">
    <EmptyStateBody>{message}</EmptyStateBody>
  </EmptyState>
);

/**
 * A view of the stage's agent run (Transcript, Logs, YAML): the view once
 * the agent run is listed (also while it waits for its pod), which owns
 * its own loading, empty and error states; before that, "appears when this
 * stage starts" for a Pending stage ("did not start" once the run has
 * ended). A started stage whose agent run is not listed yet (the
 * controller creates it a moment after the stage starts) waits for it
 * while it can still run, and says the agent never started once it ended.
 */
const AgentRunView: React.FC<AgentRunViewProps> = ({
  status,
  runEnded,
  agentRun,
  isLoading,
  isUnavailable,
  onRetry,
  updatedAt,
  notStartedMessage,
  children,
}) => {
  const { t } = useTranslation();
  if (agentRun != null) {
    return <FullHeightView>{children(agentRun)}</FullHeightView>;
  }
  if (status === "Pending") {
    // The run ended before this stage started: it never will.
    return (
      <NotStarted
        message={
          runEnded ? t("agentic.stageRun.agentNeverStarted") : notStartedMessage
        }
      />
    );
  }
  if (isLoading) {
    return <Spinner size="lg" aria-label={t("agentic.stageRun.loadingView")} />;
  }
  if (isUnavailable) {
    return (
      <Alert
        isInline
        variant="danger"
        component="h2"
        title={t("agentic.stageRun.viewErrorTitle")}
        actionLinks={
          <AlertActionLink onClick={onRetry}>
            {t("agentic.agentRun.tryAgain")}
          </AlertActionLink>
        }
      />
    );
  }
  if (isTerminalRunPhase(status)) {
    return <NotStarted message={t("agentic.stageRun.agentNeverStarted")} />;
  }
  return (
    <Stack hasGutter>
      <StackItem>
        <LiveSentence updatedAt={updatedAt}>
          {t("agentic.agentRun.refreshesWhileRunning")}
        </LiveSentence>
      </StackItem>
      <StackItem>
        {/* Under the live sentence: left-aligned with it. */}
        <SectionEmpty>{t("agentic.stageRun.waitingForAgent")}</SectionEmpty>
      </StackItem>
    </Stack>
  );
};

/** The stage page's views of the agent run, one per tab. */
export type AgentRunTab = "transcript" | "logs" | "yaml";

/** What each view says before the stage starts. */
const NOT_STARTED_KEYS: Record<AgentRunTab, string> = {
  transcript: "agentic.stageRun.transcriptNotStarted",
  logs: "agentic.stageRun.logsNotStarted",
  yaml: "agentic.stageRun.yamlNotStarted",
};

/**
 * One agent run tab of the stage page: the transcript, the log or the YAML
 * of the selected application's agent run, behind `AgentRunView`.
 */
export const StageAgentRunTab: React.FC<{
  tab: AgentRunTab;
  stageRun: StageRun;
  selection: StageAgentRunSelection;
  logsFocus: ReturnType<typeof useLogsFocus>;
}> = ({ tab, stageRun, selection, logsFocus }) => {
  const { t } = useTranslation();
  return (
    <AgentRunView
      status={selection.phase}
      runEnded={selection.runEnded}
      agentRun={selection.agentRun}
      isLoading={selection.isLoading}
      isUnavailable={selection.isUnavailable}
      onRetry={() => selection.refetch()}
      updatedAt={selection.updatedAt}
      notStartedMessage={t(NOT_STARTED_KEYS[tab])}
    >
      {(shown) =>
        tab === "transcript" ? (
          <AgentRunTranscript
            // Another application's agent run is another transcript: no
            // expanded entry or scroll position carries over.
            key={shown.name}
            agentRun={shown}
            agentName={stageRun.agent.name}
            messages={shown.liveMessages}
            phase={shown.phase}
            onViewLogs={logsFocus.viewLogs}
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
