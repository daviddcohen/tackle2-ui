/**
 * Fields the agentic controller does not serve yet, proposed upstream. Each
 * cites its proposal. `contract.ts` holds the merged CRD types only; the
 * adapters read these fields leniently, as absent on every controller today.
 */
import type { AgentRun, AgentRunStatus } from "./contract";

/**
 * Typed run usage, proposed in agentic-controller PR 282 (usage telemetry
 * ADR, open: https://github.com/konveyor/agentic-controller/pull/282): the
 * controller parses `terminationData.usage` into `AgentRunStatus.usage` (and
 * copies it to the workflow run stage). Every field is optional; absent
 * means not reported. Counts are int64 in Go; `cost` is a decimal string
 * like `ExecutionSpec.maxCost`.
 */
export interface RunUsage {
  inputTokens?: number;
  outputTokens?: number;
  peakContextUsed?: number;
  compactions?: number;
  contextUsed?: number;
  contextSize?: number;
  turnsUsed?: number;
  cost?: string;
  currency?: string;
  model?: string;
}

/** `AgentRunStatus` with the proposed typed usage (PR 282). */
export interface ProposedAgentRunStatus extends AgentRunStatus {
  usage?: RunUsage;
}

/** An AgentRun as the adapters read it: merged fields plus the proposed ones. */
export interface ProposedAgentRun extends Omit<AgentRun, "status"> {
  status?: ProposedAgentRunStatus;
}
