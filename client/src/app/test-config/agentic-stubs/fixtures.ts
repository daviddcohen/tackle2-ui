import type { AgentRunRecordingStatus, EntityId } from "@app/agentic";

/** A list read (`id` absent) or a read by id of a resource collection. */
export interface CollectionRead {
  id?: EntityId;
}

/**
 * A transcript as recorded so far: complete lines (see `recordedUpdate`) and
 * optionally a last line still being written. Each read is answered from the
 * line offset it asks for. `none` answers as "no recording".
 */
export interface TranscriptFixture {
  status: AgentRunRecordingStatus;
  skipReason?: string;
  lines?: string[];
  partial?: string;
}

/**
 * A container log as written so far. Each read is answered from the byte
 * offset or the line it asks for. Default: a live source.
 */
export interface LogFixture {
  text: string;
  source?: "live" | "saved";
  /** The recorder skips the run: its saved log is empty. */
  isNotRecorded?: boolean;
}

/** One recorded transcript line: an ACP `session/update` at `t`. */
export const recordedUpdate = (
  update: Record<string, unknown>,
  t = "2026-11-10T10:07:00Z"
) =>
  JSON.stringify({
    t,
    frame: { jsonrpc: "2.0", method: "session/update", params: { update } },
  });
