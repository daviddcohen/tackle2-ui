import * as React from "react";
import { useTranslation } from "react-i18next";
import { ChatbotContent } from "@patternfly/chatbot";
import {
  Alert,
  AlertActionLink,
  Button,
  Content,
  EmptyState,
  EmptyStateActions,
  EmptyStateFooter,
  Flex,
  FlexItem,
  Skeleton,
  Stack,
  StackItem,
} from "@patternfly/react-core";
import { css } from "@patternfly/react-styles";
import textStyles from "@patternfly/react-styles/css/utilities/Text/text";

import {
  RunStatus,
  StageAgentRun,
  StageMessage,
  TranscriptEntry,
  isAwaitingDecision,
  isTerminalRunPhase,
} from "@app/agentic";
import { useFetchAgentRunTranscript } from "@app/queries/agentic";

import { SectionEmpty } from "../../detail-section";
import { FILLS_FULL_HEIGHT_VIEW } from "../full-height-view";

import { TranscriptChat } from "./transcript-chat";
import {
  TRANSCRIPT_PAGE_SCROLL_CLASS,
  stageMessageEntries,
} from "./transcript-items";
import { useFollowLatest } from "./use-follow-latest";

import "@patternfly/chatbot/dist/css/main.css";
import "./agent-run-transcript.css";

const KEY = "agentic.agentRun.transcript";

const NO_MESSAGES: readonly StageMessage[] = [];

export interface AgentRunTranscriptProps {
  agentRun: StageAgentRun;
  agentName?: string;
  /**
   * The messages of the stage's session, from the proposed `sessionMessages`.
   * They show when the stage is not recorded.
   */
  messages?: readonly StageMessage[];
  phase: RunStatus;
  onViewLogs?: () => void;
  /**
   * What the live session showed. This is the transcript when the Hub keeps
   * none.
   */
  liveEntries?: readonly TranscriptEntry[];
  /** Without a connection the page cannot say that the agent is working. */
  isLiveAttached?: boolean;
  /** For a page whose facts already fill the screen of a phone. */
  scrollsWithPageOnPhone?: boolean;
}

/** What the agent said and did, as a chat. */
export const AgentRunTranscript: React.FC<AgentRunTranscriptProps> = ({
  agentRun,
  agentName,
  messages = NO_MESSAGES,
  phase,
  onViewLogs,
  liveEntries,
  isLiveAttached = false,
  scrollsWithPageOnPhone = false,
}) => {
  const { t } = useTranslation();
  const { transcript, isUnavailable, isLoading, fetchError, refetch } =
    useFetchAgentRunTranscript(agentRun.name, phase);
  const isRecording = transcript?.status === "recording";
  const isStageRunning = phase === "Running";
  const isEnded = isTerminalRunPhase(phase);
  const followed = isUnavailable ? liveEntries : undefined;
  const isLive =
    isRecording ||
    (followed != null && !isEnded) ||
    (isStageRunning && transcript?.status === "skipped" && messages.length > 0);
  const { ref: boxRef, resumeFollowing } = useFollowLatest(isLive);
  const isWorking =
    isLive && isStageRunning && (followed == null || isLiveAttached);
  const messageEntries = React.useMemo(
    () => stageMessageEntries(messages),
    [messages]
  );
  const name = agentName ?? t("terms.agent");

  if (isLoading) {
    return (
      <Stack hasGutter>
        <Skeleton width="40%" screenreaderText={t(`${KEY}.loading`)} />
        <Skeleton />
        <Skeleton />
        <Skeleton />
      </Stack>
    );
  }

  const errorAlert = fetchError != null && (
    <Alert
      component="h2"
      variant="danger"
      isInline
      title={t(`${KEY}.error`)}
      actionLinks={
        <AlertActionLink onClick={() => refetch()}>
          {t("agentic.fetchError.tryAgain")}
        </AlertActionLink>
      }
    />
  );
  // A failed refresh keeps the entries that were read.
  const withError = (content: React.ReactNode) =>
    errorAlert ? (
      <Stack hasGutter>
        <StackItem>{errorAlert}</StackItem>
        <StackItem>{content}</StackItem>
      </Stack>
    ) : (
      content
    );
  const noEntries = (sentence: React.ReactNode, canGrow: boolean) => (
    <Stack hasGutter>
      {sentence != null && <StackItem>{sentence}</StackItem>}
      <StackItem>
        <SectionEmpty>
          {canGrow ? t(`${KEY}.emptyRecording`) : t(`${KEY}.empty`)}
        </SectionEmpty>
      </StackItem>
    </Stack>
  );
  /** The chat fills the rest of the view and scrolls inside. */
  const withChat = (
    sentence: React.ReactNode,
    entries: readonly TranscriptEntry[]
  ) => (
    <Flex
      direction={{ default: "column" }}
      flexWrap={{ default: "nowrap" }}
      spaceItems={{ default: "spaceItemsMd" }}
      className={css(
        FILLS_FULL_HEIGHT_VIEW,
        scrollsWithPageOnPhone && TRANSCRIPT_PAGE_SCROLL_CLASS
      )}
    >
      {errorAlert && <FlexItem>{errorAlert}</FlexItem>}
      {sentence != null && <FlexItem>{sentence}</FlexItem>}
      <ChatbotContent>
        <TranscriptChat
          entries={entries}
          agentName={name}
          isStageRunning={isStageRunning}
          isWorking={isWorking}
          boxRef={boxRef}
          onScrollToLatest={resumeFollowing}
        />
      </ChatbotContent>
    </Flex>
  );

  if (followed != null) {
    const sentence = isEnded ? (
      <Content component="small" className={textStyles.textColorSubtle}>
        {t(`${KEY}.liveEnded`)}
      </Content>
    ) : null;
    if (followed.length > 0) return withChat(sentence, followed);
    return noEntries(sentence, !isEnded);
  }
  if (transcript == null) return errorAlert || null;

  // The recording starts once the agent is ready, so it can still come. After a
  // stage that waits for a decision none will.
  const isWaiting =
    transcript.status === "none" && !isEnded && !isAwaitingDecision(phase);

  if (isWaiting) {
    return withError(<SectionEmpty>{t(`${KEY}.emptyRecording`)}</SectionEmpty>);
  }

  if (transcript.status === "skipped" || transcript.status === "none") {
    if (messages.length > 0) {
      return withChat(null, messageEntries);
    }
    return withError(
      <EmptyState
        variant="sm"
        headingLevel="h2"
        titleText={t(`${KEY}.noTranscriptTitle`)}
      >
        {onViewLogs != null && (
          <EmptyStateFooter>
            <EmptyStateActions>
              <Button variant="link" onClick={onViewLogs}>
                {t(`${KEY}.viewLogs`)}
              </Button>
            </EmptyStateActions>
          </EmptyStateFooter>
        )}
      </EmptyState>
    );
  }

  // Say that the record has gaps, so that nobody trusts it as complete.
  const sentence =
    transcript.status === "incomplete" ? (
      <Content component="small" className={textStyles.textColorSubtle}>
        {t(`${KEY}.incomplete`)}
      </Content>
    ) : null;
  if (transcript.entries.length === 0) {
    return withError(noEntries(sentence, isRecording));
  }
  return withChat(sentence, transcript.entries);
};
