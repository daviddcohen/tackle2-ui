import axios from "axios";

import { AgentTestRun, AgentTestRunRequest, EntityId } from "../../../agentic";

import { AGENTIC_ENDPOINTS } from "./paths";

const { agentRuns: AGENT_RUNS } = AGENTIC_ENDPOINTS;

// ---------------------------------------------------------------------------
// Agent test runs. Real backend: partial. `/hub/agentic/agentruns` (AgentRun
// CRD): `agentId` maps to `spec.agentRef`, the application to the
// `konveyor.io/application` label and `APP_ID` env, `task` to
// `spec.instructions`; the optional `modelId`, `targetBranch` and `params` to
// `spec.gateway`, env `TARGET_BRANCH` and `spec.params` (the prototype API
// ignores them). There is no query parameter filter; filter client-side.
// ---------------------------------------------------------------------------

export const getAgentTestRuns = (agentId?: EntityId) =>
  axios
    .get<AgentTestRun[]>(AGENT_RUNS, {
      params: agentId != null ? { agentId } : undefined,
    })
    .then(({ data }) => data);

export const startAgentTestRun = (request: AgentTestRunRequest) =>
  axios.post<AgentTestRun>(AGENT_RUNS, request).then(({ data }) => data);
