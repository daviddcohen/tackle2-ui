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
  QuestionEntry,
  entryKey,
  entryTime,
  stepPresentation,
  thoughtSummary,
} from "./transcript-items";

const KEY = "agentic.agentRun.transcript";

/** The linked site must not learn this page's address or control its tab. */
const LINK_PROPS = { rel: "noopener noreferrer" };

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

const Question: React.FC<{ entry: QuestionEntry }> = ({ entry }) => {
  const { t } = useTranslation();
  return (
    <Stack>
      <StackItem className={textStyles.fontWeightBold}>
        {t(`${KEY}.question`)}
      </StackItem>
      <StackItem>
        <MarkdownContent
          content={entry.text}
          hasNoImages
          linkProps={LINK_PROPS}
          codeBlockProps={{ "aria-label": t(`${KEY}.copyCode`) }}
        />
      </StackItem>
    </Stack>
  );
};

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
          : t(`${KEY}.gap`, { duration: formatDuration(Math.max(1, seconds)) })
      }
    />
  );
};

/**
 * The local time of a turn. The date shows on the first turn and when the day
 * changes. The UTC time, which the log prints, is in the tooltip and in the
 * accessible name.
 */
const useTurnTime = (at: string, previousAt: string | undefined) => {
  const { t } = useTranslation();
  const time = dayjs(at);
  if (!time.isValid()) return undefined;
  const newDay = previousAt == null || !dayjs(previousAt).isSame(time, "day");
  return {
    shown: time.format(newDay ? "YYYY-MM-DD HH:mm:ss" : "HH:mm:ss"),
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
  /** Its number among the calls with the same title. */
  repeat?: number;
}

/**
 * One entry of a turn. A refresh keeps the unchanged entries, so the memo
 * renders only new and changed ones. Images are not loaded, because loading one
 * could send what the agent read to its address.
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
          hasNoImages
          linkProps={LINK_PROPS}
          codeBlockProps={{ "aria-label": t(`${KEY}.copyCode`) }}
        />
      );
    case "thought":
      return (
        <DeepThinking
          toggleContent={
            // The word tells a thought from a tool call.
            <span className={`${TITLE_CLASS} ${textStyles.textColorSubtle}`}>
              <span className={textStyles.textTruncate}>
                <span className={textStyles.fontWeightBold}>
                  {t(`${KEY}.thought`)}
                </span>
                {!isExpanded && <> {thoughtSummary(entry.text)}</>}
              </span>
            </span>
          }
          // A closed thought renders nothing, because a transcript can hold
          // many of them.
          body={isExpanded ? entry.text : undefined}
          isBodyMarkdown
          markdownContentProps={{ hasNoImages: true, linkProps: LINK_PROPS }}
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
    case "question":
      return <Question entry={entry} />;
    default:
      return null;
  }
});

export interface TranscriptTurnProps {
  entries: readonly TranscriptEntry[];
  isUser: boolean;
  /** Decides whether the date shows. */
  previousAt?: string;
  agentName: string;
  /** For each of `entries`. */
  expanded: readonly boolean[];
  /** The number of a repeated tool call, for each of `entries`. */
  repeats: readonly (number | undefined)[];
  onToggle: (key: string, isExpanded: boolean) => void;
  isStageRunning: boolean;
  isWorking: boolean;
}

const sameItems = <T,>(a: readonly T[], b: readonly T[]) =>
  a.length === b.length && a.every((item, index) => item === b[index]);

/**
 * One message of the chat. The comparison below looks at the entries one by
 * one, because their array is new after every refresh.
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
          // The message box announces new entries. Announcing each message
          // would read the whole transcript again at every refresh.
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
