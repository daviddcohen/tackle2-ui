/**
 * Pure logic of the transcript view: how entries group into chat messages,
 * what stays the same for an entry across refreshes, what opens expanded,
 * and how a step's status reads.
 */
import * as React from "react";
import {
  CheckCircleIcon,
  ExclamationCircleIcon,
  InProgressIcon,
  PendingIcon,
} from "@patternfly/react-icons";

import {
  StageMessage,
  TranscriptEntry,
  TranscriptToolCallStatus,
} from "@app/agentic";

/** Class of the transcript's own layout rules (agent-run-transcript.css). */
export const TRANSCRIPT_CLASS = "agent-run-transcript";

export type ToolCallEntry = Extract<TranscriptEntry, { kind: "toolCall" }>;
export type PlanEntry = Extract<TranscriptEntry, { kind: "plan" }>;
export type DividerEntry = Extract<TranscriptEntry, { kind: "gap" | "status" }>;

export interface StepPresentation {
  status?: "info" | "success" | "danger";
  /** Colour of the status label, which says the status in words. */
  color: "blue" | "green" | "red" | "grey";
  icon: React.ComponentType;
  /** Key of its text under `stepStatus`. */
  label: string;
}

/** Tool call and plan entry statuses: icon, label colour and text. */
const STEP_STATUS: Record<TranscriptToolCallStatus, StepPresentation> = {
  pending: { color: "grey", icon: PendingIcon, label: "pending" },
  inProgress: {
    status: "info",
    color: "blue",
    icon: InProgressIcon,
    label: "inProgress",
  },
  completed: {
    status: "success",
    color: "green",
    icon: CheckCircleIcon,
    label: "completed",
  },
  failed: {
    status: "danger",
    color: "red",
    icon: ExclamationCircleIcon,
    label: "failed",
  },
};

/**
 * A step still in progress when the stage stopped running (failed,
 * finished, waiting for approval) will not move on: "Not finished" with the
 * neutral pending icon, never a spinner, so the transcript does not say
 * something is running when the stage is not. The data stays as recorded.
 */
const NOT_FINISHED: StepPresentation = {
  color: "grey",
  icon: PendingIcon,
  label: "notFinished",
};

/**
 * A step that had not started when the stage stopped running will not start
 * either: "Not started", not "Pending", which says it still will.
 */
const NOT_STARTED: StepPresentation = {
  color: "grey",
  icon: PendingIcon,
  label: "notStarted",
};

export const stepPresentation = (
  status: TranscriptToolCallStatus,
  isStageRunning: boolean
): StepPresentation => {
  if (status === "inProgress" && !isStageRunning) return NOT_FINISHED;
  if (status === "pending" && !isStageRunning) return NOT_STARTED;
  return STEP_STATUS[status] ?? STEP_STATUS.pending;
};

/** ACP tool kinds with a label; any other kind adds nothing to the title. */
const TOOL_KINDS: readonly string[] = [
  "read",
  "edit",
  "delete",
  "move",
  "search",
  "execute",
  "fetch",
];

/**
 * The tool kind a tool call's toggle shows before its title: a kind with a
 * label, and only when the title does not already say it as a whole word
 * ("Search the code" says search, while "text_editor · src/Main.java" does
 * not say edit).
 */
export const shownToolKind = (entry: ToolCallEntry): string | undefined => {
  const kind = entry.toolKind;
  if (kind == null || !TOOL_KINDS.includes(kind)) return undefined;
  return new RegExp(`\\b${kind}\\b`, "i").test(entry.title) ? undefined : kind;
};

/**
 * What stays the same for an entry across refreshes: a tool call's id,
 * otherwise the entry id (folded in recording order, so stable). Keys the
 * rendered messages and the expanded state.
 */
export const entryKey = (entry: TranscriptEntry) =>
  entry.kind === "toolCall" && entry.toolCallId !== ""
    ? `tool-${entry.toolCallId}`
    : `entry-${entry.id}`;

export const entryTime = (entry: TranscriptEntry) =>
  entry.kind === "gap" ? entry.from : entry.at;

/**
 * Whether an entry opens expanded: a failed tool call (what went wrong is
 * the first thing to read), and a tool call still running while the stage
 * runs (its output is what happens now). The reader's own choice wins.
 */
export const isExpandedByDefault = (
  entry: TranscriptEntry,
  isStageRunning: boolean
) =>
  entry.kind === "toolCall" &&
  (entry.status === "failed" ||
    (entry.status === "inProgress" && isStageRunning));

/** A thought's first line, without its Markdown heading, quote or emphasis marks. */
export const thoughtSummary = (text: string) => {
  const trimmed = text.trim();
  const newline = trimmed.indexOf("\n");
  const first = newline === -1 ? trimmed : trimmed.slice(0, newline);
  return first
    .replace(/^[#>\s]+/, "")
    .replace(/[*_]{1,2}(\S(?:.*?\S)?)[*_]{1,2}/g, "$1")
    .trim();
};

/** The tool call has output or file changes to show. */
export const hasOutput = (entry: ToolCallEntry) =>
  (entry.output != null && entry.output !== "") ||
  (entry.diffs != null && entry.diffs.length > 0);

/**
 * Which tool calls repeat an earlier call's title, and as which: the
 * second "Read pom.xml" is 2, the third 3. Keyed by entry key; a title's
 * first call is not in it. Screen readers list each call's section and
 * output by name, so a repeated title gets its number to tell them apart.
 */
export const repeatNumbers = (
  entries: readonly TranscriptEntry[]
): ReadonlyMap<string, number> => {
  const seen = new Map<string, number>();
  const numbers = new Map<string, number>();
  entries.forEach((entry) => {
    if (entry.kind !== "toolCall") return;
    const count = (seen.get(entry.title) ?? 0) + 1;
    seen.set(entry.title, count);
    if (count > 1) numbers.set(entryKey(entry), count);
  });
  return numbers;
};

/** One message of the chat: a turn, or a divider between turns. */
export type TranscriptItem =
  | { kind: "divider"; key: string; entry: DividerEntry }
  | {
      kind: "turn";
      key: string;
      isUser: boolean;
      entries: TranscriptEntry[];
    };

const isUserMessage = (entry: TranscriptEntry) =>
  entry.kind === "message" && entry.role === "user";

/**
 * The entries as the chat shows them. Runtime notices and recording gaps
 * divide it; everything else is in turns, one message each. A turn starts
 * where the agent speaks: its prose, with the thoughts just before it, and
 * the tool calls, thoughts and plan after it. A user's message is a turn of
 * its own. A turn keeps its first entry's key, so it stays the same message
 * as entries join it.
 */
export const groupTranscript = (
  entries: readonly TranscriptEntry[]
): TranscriptItem[] => {
  const items: TranscriptItem[] = [];
  let turn: Extract<TranscriptItem, { kind: "turn" }> | undefined;
  entries.forEach((entry) => {
    if (entry.kind === "gap" || entry.kind === "status") {
      items.push({ kind: "divider", key: entryKey(entry), entry });
      turn = undefined;
      return;
    }
    const isUser = isUserMessage(entry);
    const joins =
      turn != null &&
      !isUser &&
      !turn.isUser &&
      (entry.kind !== "message" ||
        turn.entries.every((joined) => joined.kind === "thought"));
    if (turn != null && joins) {
      turn.entries.push(entry);
      return;
    }
    turn = { kind: "turn", key: entryKey(entry), isUser, entries: [entry] };
    items.push(turn);
  });
  return items;
};

/** When an item of the chat starts: a turn at its first entry. */
export const itemTime = (item: TranscriptItem) =>
  entryTime(item.kind === "divider" ? item.entry : item.entries[0]);

/**
 * The agent run's own messages (`StageAgentRun.liveMessages`, from the live
 * ACP session) as transcript messages, for a stage the recorder did not
 * record.
 */
export const stageMessageEntries = (
  messages: readonly StageMessage[]
): TranscriptEntry[] =>
  messages.map((message, index) => ({
    kind: "message",
    id: `stage-message-${index}`,
    at: message.timestamp,
    role: message.role,
    text: message.content,
  }));
