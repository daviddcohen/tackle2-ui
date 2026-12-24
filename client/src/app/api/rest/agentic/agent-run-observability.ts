import axios, { isAxiosError } from "axios";

import {
  AgentRunLogChunk,
  AgentRunLogSource,
  AgentRunRecordingStatus,
  AgentRunTranscriptChunk,
  StageAgentRun,
} from "../../../agentic";
import {
  StageAgentRunsContext,
  toStageAgentRuns,
} from "../../../agentic/adapters";
import { capabilities } from "../../../agentic/capabilities";
import type { AgentRun } from "../../agentic/contract";
import type { ProposedWorkflowRun } from "../../agentic/proposed";
import * as hub from "../agent-runs";

import { notServed } from "./errors";
import {
  applicationNames,
  readStageAgentRuns,
  readWorkflowRun,
} from "./execution-common";
import { joinedList, readAllAgents, readGateways } from "./lists";
import { PROPOSED_AGENTIC_PATHS as P, pathOf } from "./paths";

// Reads what an agent run did: the agent runs of a plan run, the AgentRun
// resource, and the recorded transcript and the logs, which are proposed
// routes.

/**
 * What the agent runs are joined with: Gateways, Agents and application names.
 * A list that cannot be read is left out.
 */
export const readStageAgentRunsContext =
  async (): Promise<StageAgentRunsContext> => {
    const [gateways, agents, applications] = await Promise.all([
      joinedList(readGateways),
      joinedList(readAllAgents),
      applicationNames(),
    ]);
    return {
      applicationNames: applications,
      gateways: gateways
        ? new Map(
            gateways.map((gateway) => [gateway.metadata.name ?? "", gateway])
          )
        : undefined,
      agents: agents
        ? new Map(agents.map((agent) => [agent.metadata.name ?? "", agent]))
        : undefined,
    };
  };

/**
 * The agent runs of the started stages of a plan run, in stage order. A caller
 * that holds the workflow run passes it, which saves one read.
 */
export const getPlanRunAgentRuns = async (
  run: ProposedWorkflowRun | string,
  context:
    | StageAgentRunsContext
    | Promise<StageAgentRunsContext> = readStageAgentRunsContext()
): Promise<StageAgentRun[]> => {
  const workflowRun =
    typeof run === "string" ? await readWorkflowRun(run) : run;
  const [agentRuns, joins] = await Promise.all([
    readStageAgentRuns(workflowRun),
    context,
  ]);
  return toStageAgentRuns(workflowRun, agentRuns, {
    ...joins,
    stageApproval: capabilities.stageApproval,
  });
};

export const getAgentRunResource = (name: string): Promise<AgentRun> =>
  hub.getAgentRun(name);

const RECORDING_STATUSES: readonly string[] = [
  "recording",
  "complete",
  "incomplete",
  "skipped",
  "none",
] satisfies AgentRunRecordingStatus[];

/**
 * The recorded transcript from line `offset` on. The last line may still be
 * written, so it counts only once it ends with a newline. An unknown status
 * reads as `incomplete`, because a recording exists.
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

/** How many bytes at the start of `bytes` hold whole UTF-8 characters. */
const wholeUtf8Length = (bytes: Uint8Array): number => {
  let start = bytes.length - 1;
  // Go back over continuation bytes (10xxxxxx) to the last lead byte.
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
 * Decodes the body of a failed log read, so that the Hub's message can show. A
 * log is read as bytes, and so is its error.
 */
const withTextBody = (error: unknown): unknown => {
  if (!isAxiosError(error) || error.response?.data == null) return error;
  const { response } = error;
  const text = new TextDecoder().decode(
    new Uint8Array(response.data as ArrayBuffer)
  );
  try {
    response.data = JSON.parse(text);
  } catch {
    response.data = text;
  }
  return error;
};

/**
 * One container's log from byte `offset` on, or from line `line` on. A live log
 * can end inside a character, so its last bytes are left for the next read.
 */
export const getAgentRunLog = ({
  name,
  container,
  offset = 0,
  line,
}: {
  name: string;
  container: string;
  offset?: number;
  /** Number of complete lines to skip. It replaces `offset`. */
  line?: number;
}): Promise<AgentRunLogChunk> =>
  !capabilities.agentRunLogs
    ? Promise.reject(notServed(P.agentRunLogs, "Unavailable"))
    : axios
        .get<ArrayBuffer>(pathOf(P.agentRunLogs, { name }), {
          params: line != null ? { container, line } : { container, offset },
          headers: { Accept: "text/plain" },
          responseType: "arraybuffer",
        })
        .then(({ data, headers }) => {
          const bytes = new Uint8Array(data);
          const header = String(headers["x-log-source"] ?? "");
          const source: AgentRunLogSource = LOG_SOURCES.includes(header)
            ? (header as AgentRunLogSource)
            : "live";
          // A saved log may never get the rest of a cut character, so a
          // replacement character stands for it.
          const length =
            source === "saved" ? bytes.length : wholeUtf8Length(bytes);
          return {
            container,
            source,
            ...(line == null ? { offset, nextOffset: offset + length } : {}),
            text: new TextDecoder().decode(bytes.subarray(0, length)),
            ...(source === "saved" &&
            headers["x-transcript-status"] === "skipped"
              ? { isNotRecorded: true }
              : {}),
          };
        })
        .catch((error: unknown) => {
          throw withTextBody(error);
        });
