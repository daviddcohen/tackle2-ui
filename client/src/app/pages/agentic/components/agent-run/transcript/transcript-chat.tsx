import * as React from "react";
import { useTranslation } from "react-i18next";
import { MessageBox, MessageBoxHandle } from "@patternfly/chatbot";

import { TranscriptEntry } from "@app/agentic";

import {
  TRANSCRIPT_CLASS,
  entryKey,
  groupTranscript,
  isExpandedByDefault,
  itemTime,
  repeatNumbers,
} from "./transcript-items";
import { TranscriptDivider, TranscriptTurn } from "./transcript-turn";

const KEY = "agentic.agentRun.transcript";

/** How long an announcement stays, so the same words can be said again. */
const ANNOUNCEMENT_MS = 1000;

/**
 * What the message box announces while the stage is followed: how many
 * entries arrived since the last refresh. Nothing for the entries already
 * there when the view opens. Each announcement is cleared after a moment,
 * so two batches of the same size are both read.
 */
const useNewEntriesAnnouncement = (count: number, isFollowed: boolean) => {
  const { t } = useTranslation();
  const seen = React.useRef(count);
  const [announcement, setAnnouncement] = React.useState("");
  React.useEffect(() => {
    const added = count - seen.current;
    seen.current = count;
    if (!isFollowed || added <= 0) return;
    setAnnouncement(t(`${KEY}.newEntries`, { count: added }));
    const clear = setTimeout(() => setAnnouncement(""), ANNOUNCEMENT_MS);
    return () => clearTimeout(clear);
  }, [count, isFollowed, t]);
  return announcement;
};

/**
 * Expand and collapse by entry key: the reader's own choices, and the
 * defaults already shown (`isExpandedByDefault`), so a running tool call
 * opened on its own stays open once it completes. Kept across refreshes.
 * A new default is recorded while rendering, so a refresh that brings one
 * renders once, not once more after an effect.
 */
const useExpandedEntries = (
  entries: readonly TranscriptEntry[],
  isStageRunning: boolean
) => {
  const [toggled, setToggled] = React.useState<ReadonlyMap<string, boolean>>(
    () => new Map()
  );
  const opened = entries.filter(
    (entry) =>
      !toggled.has(entryKey(entry)) &&
      isExpandedByDefault(entry, isStageRunning)
  );
  if (opened.length > 0) {
    const next = new Map(toggled);
    opened.forEach((entry) => next.set(entryKey(entry), true));
    setToggled(next);
  }
  const toggle = React.useCallback(
    (key: string, isExpanded: boolean) =>
      setToggled((previous) => new Map(previous).set(key, isExpanded)),
    []
  );
  const isExpanded = (entry: TranscriptEntry) =>
    toggled.get(entryKey(entry)) ?? isExpandedByDefault(entry, isStageRunning);
  return { isExpanded, toggle };
};

export interface TranscriptChatProps {
  entries: readonly TranscriptEntry[];
  agentName: string;
  isStageRunning: boolean;
  /** The agent is still working: loading dots end the chat. */
  isWorking: boolean;
  boxRef: React.Ref<MessageBoxHandle>;
  /** The jump button scrolls to the latest entry: follow from there on. */
  onScrollToLatest: () => void;
}

/**
 * The entries as a chat, in PatternFly Chatbot's message box: it scrolls on
 * its own, with jump buttons to the first and the latest entry. While the
 * stage is followed it opens at the latest entry and follows new ones, as
 * long as the reader stays there (`useFollowLatest`), and says how many
 * entries arrived to screen readers.
 */
export const TranscriptChat: React.FC<TranscriptChatProps> = ({
  entries,
  agentName,
  isStageRunning,
  isWorking,
  boxRef,
  onScrollToLatest,
}) => {
  const { t } = useTranslation();
  const { isExpanded, toggle } = useExpandedEntries(entries, isStageRunning);
  const items = React.useMemo(() => groupTranscript(entries), [entries]);
  const repeats = React.useMemo(() => repeatNumbers(entries), [entries]);
  const announcement = useNewEntriesAnnouncement(entries.length, isWorking);
  const backToTop = t(`${KEY}.backToTop`);
  const backToLatest = t(`${KEY}.backToLatest`);
  const last = items[items.length - 1];
  return (
    <MessageBox
      ref={boxRef}
      className={TRANSCRIPT_CLASS}
      ariaLabel={t(`${KEY}.ariaLabel`)}
      announcement={announcement}
      onScrollToBottomClick={onScrollToLatest}
      jumpButtonTopProps={{ "aria-label": backToTop }}
      jumpButtonTopTooltipProps={{ content: backToTop }}
      jumpButtonBottomProps={{ "aria-label": backToLatest }}
      jumpButtonBottomTooltipProps={{ content: backToLatest }}
    >
      {items.map((item, index) => {
        if (item.kind === "divider") {
          return <TranscriptDivider key={item.key} entry={item.entry} />;
        }
        const previous = items[index - 1];
        return (
          <TranscriptTurn
            key={item.key}
            entries={item.entries}
            isUser={item.isUser}
            previousAt={previous != null ? itemTime(previous) : undefined}
            agentName={agentName}
            expanded={item.entries.map(isExpanded)}
            repeats={item.entries.map((entry) => repeats.get(entryKey(entry)))}
            onToggle={toggle}
            isStageRunning={isStageRunning}
            isWorking={isWorking && item === last && !item.isUser}
          />
        );
      })}
    </MessageBox>
  );
};
