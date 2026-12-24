/**
 * Folds the updates of an agent's session into transcript entries and usage.
 * Recorded transcripts and live sessions use the same fold, so both show the
 * same entries.
 *
 * A recorded transcript is NDJSON: each line holds one update with its time, or
 * a gap in the recording.
 */
import type { SessionUpdate } from "@app/api/agentic/acp";
import { GOOSE_UPDATE_METHOD, PLAN_META_KEY } from "@app/api/agentic/acp";

import {
  AgentRunUsage,
  TranscriptDiff,
  TranscriptEntry,
  TranscriptPlanEntryStatus,
  TranscriptToolCallStatus,
} from "../observability";

/**
 * A connection that stayed open this long worked. Its end does not count as a
 * failed try, and the gap before it does not merge with the one after it.
 */
export const STEADY_MS = 30_000;

export type RecordedTranscriptLine =
  { t: string; frame: unknown } | { gap: { from: string; to: string } };

export interface FoldedTranscript {
  entries: TranscriptEntry[];
  usage: AgentRunUsage;
}

type JsonRecord = Record<string, unknown>;

const isRecord = (value: unknown): value is JsonRecord =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const str = (value: unknown): string =>
  typeof value === "string" ? value : "";

/** A positive number. Agents report zero for what they do not measure. */
const positive = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : undefined;

/** A turn count, which can be zero. */
const count = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isInteger(value) && value >= 0
    ? value
    : undefined;

const max = (a: number | undefined, b: number | undefined) =>
  a == null ? b : b == null ? a : Math.max(a, b);

const toIsoTime = (time: string): string => {
  const ms = Date.parse(time);
  return Number.isNaN(ms) ? time : new Date(ms).toISOString();
};

const isRecordedLine = (value: unknown): value is RecordedTranscriptLine => {
  if (!isRecord(value)) return false;
  if (isRecord(value.gap)) {
    return (
      typeof value.gap.from === "string" && typeof value.gap.to === "string"
    );
  }
  return typeof value.t === "string" && "frame" in value;
};

/**
 * The lines of a recorded transcript. A line that does not parse is dropped,
 * such as the last one while it is still being written.
 */
export const parseRecordedTranscript = (
  ndjson: string
): RecordedTranscriptLine[] =>
  ndjson.split("\n").flatMap((line) => {
    if (line.trim() === "") return [];
    try {
      const value: unknown = JSON.parse(line);
      return isRecordedLine(value) ? [value] : [];
    } catch {
      return [];
    }
  });

/**
 * The update in a recorded frame, if it holds one that the live session would
 * show too (`AcpSession.handleNotification`).
 */
const frameToUpdate = (frame: unknown): SessionUpdate | undefined => {
  if (!isRecord(frame)) return undefined;
  if (frame.method !== "session/update" && frame.method !== GOOSE_UPDATE_METHOD)
    return undefined;
  const update = isRecord(frame.params) ? frame.params.update : undefined;
  return isRecord(update) && typeof update.sessionUpdate === "string"
    ? (update as SessionUpdate)
    : undefined;
};

interface UsageFold {
  usage: AgentRunUsage;
  /** Sum of the cost of each response, for agents that report no total. */
  summedCost?: number;
}

/**
 * Adds one usage update.
 *
 * `usage_update` reports totals, so its latest value wins. goose names the
 * fields differently from the ACP standard and gives its cost in USD.
 * `message_usage` reports one model call, so its values are counted, compared
 * or summed.
 */
const mergeUsage = (fold: UsageFold, update: SessionUpdate): UsageFold => {
  const { usage } = fold;
  if (update.sessionUpdate === "message_usage") {
    const data = isRecord(update.usage) ? update.usage : {};
    const cost = positive(data.cost);
    return {
      usage: {
        ...usage,
        compactions:
          (usage.compactions ?? 0) + (data.isCompaction === true ? 1 : 0),
        peakContextUsed: max(usage.peakContextUsed, positive(data.inputTokens)),
      },
      summedCost:
        cost == null ? fold.summedCost : (fold.summedCost ?? 0) + cost,
    };
  }
  if (update.sessionUpdate !== "usage_update") return fold;
  const standardCost = isRecord(update.cost) ? update.cost : undefined;
  const gooseCost = positive(update.accumulatedCost);
  const used = positive(update.used);
  return {
    ...fold,
    usage: {
      ...usage,
      contextUsed: used ?? usage.contextUsed,
      contextSize:
        positive(update.contextLimit) ??
        positive(update.size) ??
        usage.contextSize,
      peakContextUsed: max(usage.peakContextUsed, used),
      inputTokens: positive(update.accumulatedInputTokens) ?? usage.inputTokens,
      outputTokens:
        positive(update.accumulatedOutputTokens) ?? usage.outputTokens,
      cost: gooseCost ?? positive(standardCost?.amount) ?? usage.cost,
      currency:
        str(standardCost?.currency) ||
        usage.currency ||
        (gooseCost != null ? "USD" : undefined),
    },
  };
};

/** Turns, turn budget and model, which the harness sends with its plan. */
const mergePlanUsage = (
  usage: AgentRunUsage,
  update: SessionUpdate
): AgentRunUsage => {
  if (!Array.isArray(update.entries)) return usage;
  let next = usage;
  update.entries.forEach((entry) => {
    const meta =
      isRecord(entry) && isRecord(entry._meta)
        ? entry._meta[PLAN_META_KEY]
        : undefined;
    if (!isRecord(meta)) return;
    next = {
      ...next,
      turnsUsed: count(meta.turnsUsed) ?? next.turnsUsed,
      maxTurns: positive(meta.maxTurns) ?? next.maxTurns,
      model: str(meta.model) || next.model,
    };
  });
  return next;
};

const finalUsage = ({ usage, summedCost }: UsageFold): AgentRunUsage => {
  const cost = usage.cost ?? summedCost;
  return {
    ...usage,
    cost,
    currency: usage.currency ?? (cost != null ? "USD" : undefined),
  };
};

const TOOL_STATUSES: Record<string, TranscriptToolCallStatus> = {
  pending: "pending",
  in_progress: "inProgress",
  completed: "completed",
  failed: "failed",
};

const PLAN_STATUSES: Record<string, TranscriptPlanEntryStatus> = {
  pending: "pending",
  in_progress: "inProgress",
  completed: "completed",
};

const contentText = (content: unknown): string =>
  isRecord(content) && content.type === "text" ? str(content.text) : "";

const gooseMeta = (update: SessionUpdate): JsonRecord =>
  isRecord(update._meta) && isRecord(update._meta.goose)
    ? update._meta.goose
    : {};

const messageIdOf = (update: SessionUpdate): string =>
  str(gooseMeta(update).messageId) || str(update.messageId);

const toolOutput = (content: unknown[]): string | undefined =>
  content
    .map((block) =>
      isRecord(block) && block.type === "content"
        ? contentText(block.content)
        : ""
    )
    .filter((text) => text !== "")
    .join("\n") || undefined;

const toolDiffs = (content: unknown[]): TranscriptDiff[] | undefined => {
  const diffs = content.flatMap((block) =>
    isRecord(block) &&
    block.type === "diff" &&
    typeof block.path === "string" &&
    typeof block.newText === "string"
      ? [
          {
            path: block.path,
            oldText:
              typeof block.oldText === "string" ? block.oldText : undefined,
            newText: block.newText,
          },
        ]
      : []
  );
  return diffs.length > 0 ? diffs : undefined;
};

/**
 * Folds updates in order. An entry's id is its position, so folding the same
 * updates again after a refresh gives the same ids.
 */
export class TranscriptFolder {
  private readonly items: TranscriptEntry[] = [];
  private usageFold: UsageFold = { usage: {} };
  private nextId = 0;
  /** The message that the last entry's text belongs to. */
  private streamMessageId = "";
  /** The notices that the harness may repeat while a page connects. */
  private repeatable: string[] = [];
  /** The tool calls that wait for an answer to a permission request. */
  private readonly held = new Set<string>();

  apply(update: SessionUpdate, at: string): void {
    const time = toIsoTime(at);
    switch (update.sessionUpdate) {
      case "usage_update":
      case "message_usage":
        this.usageFold = mergeUsage(this.usageFold, update);
        return;
      case "agent_message_chunk":
      case "agent_thought_chunk":
        this.appendChunk(update, time);
        return;
      case "user_message_chunk":
        // Other user chunks repeat the prompt that the harness sent.
        if (gooseMeta(update).steer === true) this.appendChunk(update, time);
        return;
      case "plan":
        this.applyPlan(update, time);
        return;
      case "tool_call":
      case "tool_call_update":
        this.applyToolCall(update, time);
        return;
      case "status_message": {
        // Other status messages are progress lines, which the next one
        // replaces.
        const status = isRecord(update.status) ? update.status : {};
        const text = str(status.message);
        if (status.type !== "notice" || text === "") return;
        const repeated = this.repeatable.indexOf(text);
        if (repeated >= 0) this.repeatable.splice(repeated, 1);
        else this.push({ kind: "status", id: "", at: time, text });
        return;
      }
      default:
        return;
    }
  }

  /**
   * Call this before a page connects. Until `endReplay` the harness repeats its
   * earlier notices, and only their text tells them apart from new ones, so
   * each one is skipped once. It also offers the open permission requests
   * again.
   */
  startReplay(): void {
    this.held.forEach((toolCallId) => this.hold(toolCallId, false));
    this.repeatable = this.items.flatMap((item) =>
      item.kind === "status" ? [item.text] : []
    );
  }

  endReplay(): void {
    this.repeatable = [];
  }

  /**
   * Marks a tool call as waiting for the answer to a permission request. The
   * agent announces such a call without a status, so it would show as running.
   */
  hold(toolCallId: string, isHeld: boolean): void {
    if (isHeld) this.held.add(toolCallId);
    else if (!this.held.delete(toolCallId)) return;
    const index = this.items.findIndex(
      (item) => item.kind === "toolCall" && item.toolCallId === toolCallId
    );
    const call = this.items[index];
    if (call?.kind !== "toolCall") return;
    if (call.status === (isHeld ? "inProgress" : "pending")) {
      this.items[index] = {
        ...call,
        status: isHeld ? "pending" : "inProgress",
      };
    }
  }

  /**
   * Adds a question that the agent asked a person. The harness offers an open
   * question again to each page that connects, so a known one is skipped.
   */
  question(askId: string, text: string, at: string): void {
    if (text.trim() === "") return;
    const isFolded = this.items.some(
      (item) => item.kind === "question" && item.askId === askId
    );
    if (isFolded) return;
    this.push({ kind: "question", id: "", at: toIsoTime(at), askId, text });
  }

  /**
   * Marks a time without a connection. Gaps with only short connections between
   * them become one gap.
   */
  gap(from: string, to: string): void {
    const last = this.items[this.items.length - 1];
    if (
      last?.kind === "gap" &&
      Date.parse(from) - Date.parse(last.to) < STEADY_MS
    ) {
      this.items[this.items.length - 1] = { ...last, to: toIsoTime(to) };
      return;
    }
    this.push({
      kind: "gap",
      id: "",
      from: toIsoTime(from),
      to: toIsoTime(to),
    });
  }

  entries(): TranscriptEntry[] {
    return [...this.items];
  }

  /**
   * `isWhole` says that every update of the run was folded. Without it, a sum
   * of the costs seen would be too low, so only a reported total counts.
   */
  result(isWhole = false): FoldedTranscript {
    const { usage, summedCost } = this.usageFold;
    return {
      entries: this.entries(),
      usage: finalUsage({
        usage,
        summedCost: isWhole ? summedCost : undefined,
      }),
    };
  }

  private push(entry: TranscriptEntry) {
    this.items.push({ ...entry, id: String(this.nextId++) });
    this.streamMessageId = "";
  }

  private appendChunk(update: SessionUpdate, at: string) {
    const text = contentText(update.content);
    if (text === "") return;
    const messageId = messageIdOf(update);
    const kind =
      update.sessionUpdate === "agent_thought_chunk" ? "thought" : "message";
    const role =
      update.sessionUpdate === "user_message_chunk" ? "user" : "agent";
    const last = this.items[this.items.length - 1];
    const continues =
      last != null &&
      last.kind === kind &&
      (last.kind !== "message" || last.role === role) &&
      (messageId === "" ||
        this.streamMessageId === "" ||
        messageId === this.streamMessageId);
    if (continues && (last.kind === "message" || last.kind === "thought")) {
      this.items[this.items.length - 1] = { ...last, text: last.text + text };
    } else {
      this.push(
        kind === "thought"
          ? { kind, id: "", at, text }
          : { kind, id: "", at, role, text }
      );
    }
    if (messageId !== "") this.streamMessageId = messageId;
  }

  private applyPlan(update: SessionUpdate, at: string) {
    this.usageFold = {
      ...this.usageFold,
      usage: mergePlanUsage(this.usageFold.usage, update),
    };
    const entries = Array.isArray(update.entries)
      ? update.entries.filter(isRecord).flatMap((entry) => {
          const content = str(entry.content);
          return content === ""
            ? []
            : [
                {
                  content,
                  status: PLAN_STATUSES[str(entry.status)] ?? "pending",
                },
              ];
        })
      : [];
    if (entries.length === 0) return;
    // Each plan is complete, so it replaces the previous one.
    const index = this.items.findIndex((item) => item.kind === "plan");
    const previous = this.items[index];
    if (previous?.kind === "plan") {
      this.items[index] = { ...previous, entries };
      return;
    }
    this.push({ kind: "plan", id: "", at, entries });
  }

  private applyToolCall(update: SessionUpdate, at: string) {
    const toolCallId = str(update.toolCallId);
    const status = TOOL_STATUSES[str(update.status)];
    // An update without `content` keeps the content that the call has.
    const content = Array.isArray(update.content)
      ? {
          output: toolOutput(update.content),
          diffs: toolDiffs(update.content),
        }
      : undefined;
    // No update can name a call without an id, so it is always a new entry.
    const isNewIdlessCall =
      update.sessionUpdate !== "tool_call_update" && toolCallId === "";
    let index = -1;
    for (let i = this.items.length - 1; i >= 0 && !isNewIdlessCall; i--) {
      const item = this.items[i];
      if (item.kind === "toolCall" && item.toolCallId === toolCallId) {
        index = i;
        break;
      }
    }
    if (index === -1) {
      if (update.sessionUpdate === "tool_call_update") return;
      this.push({
        kind: "toolCall",
        id: "",
        at,
        toolCallId,
        title: str(update.title),
        toolKind: str(update.kind) || undefined,
        // goose announces a call without a status when it starts it.
        status:
          status ??
          (gooseMeta(update).toolCall != null && !this.held.has(toolCallId)
            ? "inProgress"
            : "pending"),
        ...content,
      });
      return;
    }
    const call = this.items[index];
    if (call.kind !== "toolCall") return;
    this.items[index] = {
      ...call,
      title: str(update.title) || call.title,
      toolKind: str(update.kind) || call.toolKind,
      status: status ?? call.status,
      ...content,
    };
  }
}

export const foldTranscript = (
  lines: readonly RecordedTranscriptLine[]
): FoldedTranscript => {
  const folder = new TranscriptFolder();
  lines.forEach((line) => {
    if ("gap" in line) {
      folder.gap(line.gap.from, line.gap.to);
      return;
    }
    const update = frameToUpdate(line.frame);
    if (update != null) folder.apply(update, line.t);
  });
  return folder.result(!lines.some((line) => "gap" in line));
};
