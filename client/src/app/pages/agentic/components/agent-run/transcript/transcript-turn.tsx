import * as React from "react";
import dayjs from "dayjs";
import { useTranslation } from "react-i18next";
import {
  DeepThinking,
  MarkdownContent,
  Message,
  MessageAndActions,
  MessageDivider,
  MessageLoading,
} from "@patternfly/chatbot";
import {
  List,
  ListItem,
  Stack,
  StackItem,
  Tooltip,
} from "@patternfly/react-core";
import { UserIcon } from "@patternfly/react-icons";
import textStyles from "@patternfly/react-styles/css/utilities/Text/text";

import { TranscriptEntry } from "@app/agentic";
import { IconedStatus } from "@app/components/Icons/IconedStatus";
import { formatDuration } from "@app/utils/agentic";
import { formatDate } from "@app/utils/utils";

import { messageTimestampOf } from "./chatbot-dom";
import { TITLE_CLASS, ToolCall } from "./tool-call";
import {
  DividerEntry,
  PlanEntry,
  entryKey,
  entryTime,
  stepPresentation,
  thoughtSummary,
} from "./transcript-items";

const KEY = "agentic.agentRun.transcript";

/** The plan: its steps with their status in icon and words. */
const PlanSteps: React.FC<{ entry: PlanEntry; isStageRunning: boolean }> = ({
  entry,
  isStageRunning,
}) => {
  const { t } = useTranslation();
  return (
    <Stack>
      <StackItem className={textStyles.fontWeightBold}>
        {t(`${KEY}.planLatest`)}
      </StackItem>
      <StackItem>
        <List isPlain>
          {entry.entries.map((step, index) => {
            const presentation = stepPresentation(step.status, isStageRunning);
            return (
              <ListItem key={index}>
                <IconedStatus
                  status={presentation.status}
                  icon={<presentation.icon />}
                  label={
                    <>
                      {step.content}{" "}
                      <span className={textStyles.textColorSubtle}>
                        {t(`${KEY}.stepStatus.${presentation.label}`)}
                      </span>
                    </>
                  }
                />
              </ListItem>
            );
          })}
        </List>
      </StackItem>
    </Stack>
  );
};

/** A notice or a recording gap, between turns. */
export const TranscriptDivider: React.FC<{ entry: DividerEntry }> = ({
  entry,
}) => {
  const { t } = useTranslation();
  if (entry.kind === "status") {
    return <MessageDivider variant="inset" content={entry.text} />;
  }
  const seconds = Math.round(
    (Date.parse(entry.to) - Date.parse(entry.from)) / 1000
  );
  return (
    <MessageDivider
      variant="inset"
      content={
        Number.isNaN(seconds)
          ? t(`${KEY}.gapUnknown`)
          : t(`${KEY}.gap`, { duration: formatDuration(Math.max(0, seconds)) })
      }
    />
  );
};

/**
 * Time of day in the locale's format, local like the page header; the date
 * too on the first turn and when the day changes. The UTC time, as the log
 * prints it, so a turn can be matched to its log lines, is in the tooltip
 * of the time and in the message's accessible name.
 */
const useTurnTime = (at: string, previousAt: string | undefined) => {
  const { t } = useTranslation();
  const time = dayjs(at);
  if (!time.isValid()) return undefined;
  const newDay = previousAt == null || !dayjs(previousAt).isSame(time, "day");
  return {
    shown: time.format(newDay ? "ll LTS" : "LTS"),
    tooltip: t(`${KEY}.timeTooltip`, {
      local: formatDate(time.toDate()),
      utc: time.toISOString(),
    }),
    utc: time.utc().format("HH:mm:ss"),
  };
};

interface TranscriptPartProps {
  entry: TranscriptEntry;
  isExpanded: boolean;
  onToggle: (key: string, isExpanded: boolean) => void;
  isStageRunning: boolean;
  /** A tool call's number among the calls with its title (`repeatNumbers`). */
  repeat?: number;
}

/**
 * One entry inside a turn: the agent's prose as Markdown, a tool call as a
 * card that expands to its output, a thought as a collapsed reasoning card,
 * the plan as its steps. Memoized: a refresh keeps unchanged entries
 * referentially equal (structural sharing), so only new or changed entries
 * render again.
 */
const TranscriptPart = React.memo(function TranscriptPart({
  entry,
  isExpanded,
  onToggle,
  isStageRunning,
  repeat,
}: TranscriptPartProps) {
  const { t } = useTranslation();
  const key = entryKey(entry);
  const idPrefix = `transcript-${key}`;
  const toggleId = `${idPrefix}-toggle`;
  const onExpandToggle = (_event: React.MouseEvent, next: boolean) =>
    onToggle(key, next);
  switch (entry.kind) {
    case "message":
      return (
        <MarkdownContent
          content={entry.text}
          codeBlockProps={{ "aria-label": t(`${KEY}.copyCode`) }}
        />
      );
    case "thought":
      return (
        <DeepThinking
          toggleContent={
            // Reasoning, not a tool: a leading word and subtle text. Open,
            // the body shows the whole thought, so the toggle says the word.
            <span className={`${TITLE_CLASS} ${textStyles.textColorSubtle}`}>
              <span className={textStyles.textTruncate}>
                <span className={textStyles.fontWeightBold}>
                  {t(`${KEY}.thought`)}
                </span>
                {!isExpanded && <> {thoughtSummary(entry.text)}</>}
              </span>
            </span>
          }
          // Rendered only when open: a long transcript has many thoughts.
          body={isExpanded ? entry.text : undefined}
          isBodyMarkdown
          expandableSectionProps={{
            isExpanded,
            onToggle: onExpandToggle,
            toggleId,
          }}
        />
      );
    case "toolCall":
      return (
        <ToolCall
          entry={entry}
          isExpanded={isExpanded}
          onToggle={onExpandToggle}
          idPrefix={idPrefix}
          toggleId={toggleId}
          isStageRunning={isStageRunning}
          repeat={repeat}
        />
      );
    case "plan":
      return <PlanSteps entry={entry} isStageRunning={isStageRunning} />;
    default:
      return null;
  }
});

export interface TranscriptTurnProps {
  entries: readonly TranscriptEntry[];
  isUser: boolean;
  /** Time of the turn above, so the date shows when the day changes. */
  previousAt?: string;
  /** Shown on the agent's turns. */
  agentName: string;
  /** Whether each entry is expanded, in the order of `entries`. */
  expanded: readonly boolean[];
  /** Each entry's `repeatNumbers` number, in the order of `entries`. */
  repeats: readonly (number | undefined)[];
  onToggle: (key: string, isExpanded: boolean) => void;
  isStageRunning: boolean;
  /** The agent is still working: loading dots end the turn. */
  isWorking: boolean;
}

const sameItems = <T,>(a: readonly T[], b: readonly T[]) =>
  a.length === b.length && a.every((item, index) => item === b[index]);

/**
 * A turn as one chat message (PatternFly Chatbot's custom message
 * structure): who and when once, then its entries. Rendered again only
 * when one of its entries or their expansion changes.
 */
export const TranscriptTurn = React.memo(
  function TranscriptTurn({
    entries,
    isUser,
    previousAt,
    agentName,
    expanded,
    repeats,
    onToggle,
    isStageRunning,
    isWorking,
  }: TranscriptTurnProps) {
    const { t } = useTranslation();
    const sectionRef = React.useRef<HTMLDivElement>(null);
    const time = useTurnTime(entryTime(entries[0]), previousAt);
    const name = isUser ? t(`${KEY}.userName`) : agentName;
    // Message gives no ref to its Timestamp (patternfly/chatbot#938): found
    // inside the message after each commit, for the UTC tooltip.
    const timeRef = React.useRef<HTMLElement | null>(null);
    React.useLayoutEffect(() => {
      timeRef.current = messageTimestampOf(sectionRef.current);
    });
    return (
      <>
        <Message
          ref={sectionRef}
          role={isUser ? "user" : "bot"}
          name={name}
          botWord={t(`${KEY}.aiLabel`)}
          avatar={isUser ? <UserIcon /> : undefined}
          avatarProps={isUser ? { color: "gray" } : undefined}
          timestamp={time?.shown ?? ""}
          // Without a time PF's Timestamp would show the render time
          // (patternfly/chatbot#938): hidden by agent-run-transcript.css.
          data-has-time={time != null}
          aria-label={
            time != null
              ? t(`${KEY}.messageLabel`, {
                  name,
                  time: time.shown,
                  utc: time.utc,
                })
              : t(`${KEY}.messageLabelNoTime`, { name })
          }
          // A refresh re-renders the transcript: announcing every message
          // would read it all again. The message box announces new entries.
          isLiveRegion={false}
        >
          <MessageAndActions>
            {entries.map((entry, index) => (
              <TranscriptPart
                key={entryKey(entry)}
                entry={entry}
                isExpanded={expanded[index]}
                onToggle={onToggle}
                isStageRunning={isStageRunning}
                repeat={repeats[index]}
              />
            ))}
            {isWorking && <MessageLoading loadingWord={t(`${KEY}.working`)} />}
          </MessageAndActions>
        </Message>
        {time != null && (
          <Tooltip
            content={time.tooltip}
            aria-live="off"
            triggerRef={timeRef}
          />
        )}
      </>
    );
  },
  (previous, next) =>
    previous.isUser === next.isUser &&
    previous.previousAt === next.previousAt &&
    previous.agentName === next.agentName &&
    previous.onToggle === next.onToggle &&
    previous.isStageRunning === next.isStageRunning &&
    previous.isWorking === next.isWorking &&
    sameItems(previous.entries, next.entries) &&
    sameItems(previous.expanded, next.expanded) &&
    sameItems(previous.repeats, next.repeats)
);
