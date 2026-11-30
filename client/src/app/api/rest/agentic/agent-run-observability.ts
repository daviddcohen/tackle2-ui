import axios from "axios";

import {
  AgentRunLogChunk,
  AgentRunLogSource,
  AgentRunRecordingStatus,
  AgentRunTranscriptChunk,
  EntityId,
  StageAgentRun,
} from "../../../agentic";
import { toStageAgentRuns } from "../../../agentic/adapters";
import { capabilities } from "../../../agentic/capabilities";
import type { AgentRun } from "../../agentic/contract";
import * as hub from "../agent-runs";

import { hubCall, notServed } from "./errors";
import {
  applicationNames,
  planRunNotFound,
  readBatch,
  readStageAgentRuns,
} from "./execution-common";
import { joinedList, readGateways } from "./lists";
import { PROPOSED_AGENTIC_PATHS as P, pathOf } from "./paths";

// ---------------------------------------------------------------------------
// Run observability: the AgentRun behind each started stage and
// application of a plan run (`status.stages[].agentRunName` of the batch's
// workflow runs, one GET `/hub/agentic/agentruns/:name` each), the AgentRun
// resource itself, and, proposed, the recorded transcript
// (`agentRunTranscript`) and the pod logs (`agentRunLogs`) of an agent run.
// ---------------------------------------------------------------------------

/**
 * The stage agent runs of a plan run: per started stage in order, one per
 * application in batch order. Joined: the Gateways (context window, model)
 * and application names.
 */
export const getPlanRunAgentRuns = async (
  runId: EntityId
): Promise<StageAgentRun[]> => {
  const batch = await hubCall(() => readBatch(runId));
  if (batch.length === 0) throw planRunNotFound(runId);
  const [agentRuns, gateways, applications] = await Promise.all([
    hubCall(() => readStageAgentRuns(batch)),
    joinedList(readGateways),
    applicationNames(),
  ]);
  return toStageAgentRuns(batch, agentRuns, {
    applicationNames: applications,
    gateways: gateways
      ? new Map(
          gateways.map((gateway) => [gateway.metadata.name ?? "", gateway])
        )
      : undefined,
    stageApproval: capabilities.stageApproval,
  });
};

/** The AgentRun resource itself (CRD shape), for the YAML/JSON view. */
export const getAgentRunResource = (name: string): Promise<AgentRun> =>
  hubCall(() => hub.getAgentRun(name));

const RECORDING_STATUSES: readonly string[] = [
  "recording",
  "complete",
  "incomplete",
  "skipped",
  "none",
] satisfies AgentRunRecordingStatus[];

/**
 * The recorded transcript from line `offset` on (`agentRunTranscript`):
 * NDJSON lines with the recording status in `X-Transcript-Status` and
 * `X-Transcript-Skip-Reason` (ADR 0024, agentic-controller#353).
 * Only lines ended by a newline are returned and counted in `nextOffset`: a
 * line still being written is read again, whole, from `nextOffset`. A status
 * the UI does not know is read as `incomplete` (a recording exists, nothing
 * says it is whole). A 404 rejects: no recording (yet). Without
 * `agentRunTranscript` it rejects as Unavailable and sends nothing.
 */
export const getAgentRunTranscript = (
  name: string,
  offset = 0
): Promise<AgentRunTranscriptChunk> =>
  !capabilities.agentRunTranscript
    ? Promise.reject(notServed(P.agentRunTranscript, "Unavailable"))
    : axios
        .get<string>(pathOf(P.agentRunTranscript, { name }), {
          params: { offset },
          headers: { Accept: "application/x-ndjson" },
          // The body is NDJSON, never one JSON document: keep it as text.
          responseType: "text",
          transformResponse: (data: unknown) => data,
        })
        .then(({ data, headers }): AgentRunTranscriptChunk => {
          const body = typeof data === "string" ? data : "";
          const end = body.lastIndexOf("\n");
          const lines = end === -1 ? [] : body.slice(0, end).split("\n");
          const status = String(headers["x-transcript-status"] ?? "");
          const skipReason = headers["x-transcript-skip-reason"];
          return {
            status: RECORDING_STATUSES.includes(status)
              ? (status as AgentRunRecordingStatus)
              : "incomplete",
            ...(typeof skipReason === "string" && skipReason !== ""
              ? { skipReason }
              : {}),
            lines,
            nextOffset: offset + lines.length,
          };
        });

/**
 * How many leading bytes of `bytes` are whole UTF-8 characters: a
 * character the chunk cut is left for the next read.
 */
export const wholeUtf8Length = (bytes: Uint8Array): number => {
  let start = bytes.length - 1;
  // Back up over continuation bytes (10xxxxxx) to the last lead byte.
  while (
    start >= 0 &&
    start > bytes.length - 4 &&
    (bytes[start] & 0xc0) === 0x80
  ) {
    start--;
  }
  if (start < 0) return 0;
  const lead = bytes[start];
  const width =
    lead < 0x80
      ? 1
      : lead >= 0xf0
        ? 4
        : lead >= 0xe0
          ? 3
          : lead >= 0xc0
            ? 2
            : 1;
  return start + width <= bytes.length ? bytes.length : start;
};

const LOG_SOURCES: readonly string[] = [
  "live",
  "saved",
] satisfies AgentRunLogSource[];

/**
 * One container's log from byte `offset` on (`agentRunLogs`): `text/plain`
 * with `X-Log-Source`. Only whole UTF-8 characters of a live log are
 * returned and counted in `nextOffset`, so a character split across reads
 * is read again, whole. A saved log is complete: the run ended and nothing
 * more comes, so all of it is returned, a cut last character replaced. A source
 * the UI does not know is read as live. A 404 rejects: nothing written yet.
 * Without `agentRunLogs` it rejects as Unavailable and sends nothing.
 */
export const getAgentRunLog = ({
  name,
  container,
  offset = 0,
}: {
  name: string;
  container: string;
  offset?: number;
}): Promise<AgentRunLogChunk> =>
  !capabilities.agentRunLogs
    ? Promise.reject(notServed(P.agentRunLogs, "Unavailable"))
    : axios
        .get<ArrayBuffer>(pathOf(P.agentRunLogs, { name }), {
          params: { container, offset },
          headers: { Accept: "text/plain" },
          responseType: "arraybuffer",
        })
        .then(({ data, headers }) => {
          const bytes = new Uint8Array(data);
          const header = String(headers["x-log-source"] ?? "");
          const source: AgentRunLogSource = LOG_SOURCES.includes(header)
            ? (header as AgentRunLogSource)
            : "live";
          // A saved log is whole: a character cut at its end never
          // completes, so it is shown replaced rather than held back.
          const length =
            source === "saved" ? bytes.length : wholeUtf8Length(bytes);
          return {
            container,
            source,
            offset,
            nextOffset: offset + length,
            text: new TextDecoder().decode(bytes.subarray(0, length)),
            complete: source === "saved",
          };
        });
