import axios from "axios";

import { EntityId, PlanRun } from "../../../agentic";

import { AGENTIC_ENDPOINTS, id } from "./paths";

const { planRuns: PLAN_RUNS } = AGENTIC_ENDPOINTS;

// ---------------------------------------------------------------------------
// Plan runs. Real backend: partial. `/hub/agentic/workflowruns`
// (AgentWorkflowRun CRD, one run per application; no PUT). Stage runs map to
// `status.stages[]` plus the referenced AgentRun; messages come from the ACP
// transcript (WebSocket). The per-stage approve endpoint is missing: approval
// is an ACP `session/request_permission` response, per tool call, inside a
// live session; with nobody attached the harness denies it.
// ---------------------------------------------------------------------------

export const getPlanRuns = (planId?: EntityId) =>
  axios
    .get<PlanRun[]>(PLAN_RUNS, {
      params: planId != null ? { planId } : undefined,
    })
    .then(({ data }) => data);

export const getPlanRunById = (runId: EntityId) =>
  axios.get<PlanRun>(`${PLAN_RUNS}/${id(runId)}`).then(({ data }) => data);

export const approveStageRun = ({
  runId,
  stageId,
}: {
  runId: EntityId;
  stageId: EntityId;
}) =>
  axios
    .post<PlanRun>(`${PLAN_RUNS}/${id(runId)}/stages/${id(stageId)}/approve`)
    .then(({ data }) => data);
