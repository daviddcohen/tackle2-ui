import axios from "axios";

import {
  AgentRunLogChunk,
  AgentRunRecordingStatus,
  AgentRunTranscriptChunk,
  EntityId,
  StageAgentRun,
} from "../../../agentic";
import type { AgentRun } from "../../agentic/contract";

import { AGENTIC_ENDPOINTS, id } from "./paths";

const { agentRuns: AGENT_RUNS, planRuns: PLAN_RUNS } = AGENTIC_ENDPOINTS;

// ---------------------------------------------------------------------------
// Run observability (one AgentRun per started stage). Real backend: partial.
// - agent runs of a plan run: `status.stages[].agentRunName` of GET
//   `/hub/agentic/workflowruns/:name`, then GET `/hub/agentic/agentruns/:name`
//   per stage (merged), mapped by `toStageAgentRun`;
// - the AgentRun resource: GET `/hub/agentic/agentruns/:name` (merged);
// - transcript and logs: GET `/hub/agentic/agentruns/:name/transcript?offset`
//   (NDJSON lines, fold with `foldTranscript`) and
//   `.../logs?container&offset` (text plus `X-Log-Source`), observability
//   hub branch only (agentic-controller#341).
// The prototype serves stage agent runs under `/agent-runs/:name`, next to the
// agent test runs: both are AgentRuns on the Hub.
// ---------------------------------------------------------------------------

/** The AgentRun of every started stage of a plan run, in stage order. */
export const getPlanRunAgentRuns = (runId: EntityId) =>
  axios
    .get<StageAgentRun[]>(`${PLAN_RUNS}/${id(runId)}/agent-runs`)
    .then(({ data }) => data);

/** The AgentRun resource itself (CRD shape), for the YAML/JSON view. */
export const getAgentRunResource = (name: string) =>
  axios.get<AgentRun>(`${AGENT_RUNS}/${id(name)}`).then(({ data }) => data);

const RECORDING_STATUSES: readonly string[] = [
  "recording",
  "complete",
  "incomplete",
  "skipped",
  "none",
] satisfies AgentRunRecordingStatus[];

/**
 * The recorded transcript from line `offset` on: NDJSON lines with the
 * recording status in `X-Transcript-Status` and `X-Transcript-Skip-Reason`
 * (observability hub branch; ADR 0024, agentic-controller#353, proposed).
 * Only lines ended by a newline are returned and counted in `nextOffset`: a
 * line still being written is read again, whole, from `nextOffset`. A status
 * the UI does not know is read as `incomplete` (a recording exists, nothing
 * says it is whole). A 404 rejects: no recording (yet).
 */
export const getAgentRunTranscript = (name: string, offset = 0) =>
  axios
    .get<string>(`${AGENT_RUNS}/${id(name)}/transcript`, {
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

/** The log text of one container from `offset` (bytes) on. */
export const getAgentRunLog = ({
  name,
  container,
  offset = 0,
}: {
  name: string;
  container: string;
  offset?: number;
}) =>
  axios
    .get<AgentRunLogChunk>(`${AGENT_RUNS}/${id(name)}/logs`, {
      params: { container, offset },
    })
    .then(({ data }) => data);
