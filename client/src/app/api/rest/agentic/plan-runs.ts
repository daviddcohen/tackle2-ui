import axios, { isAxiosError } from "axios";

import { EntityId, PlanRun } from "../../../agentic";
import { PlanRunContext, toPlanRun } from "../../../agentic/adapters";
import { capabilities } from "../../../agentic/capabilities";
import type {
  ProposedWorkflow,
  ProposedWorkflowRun,
} from "../../agentic/proposed";
import { deleteWorkflowRun } from "../agent-runs";

import type { Translate } from "./application-migrations";
import { notServed } from "./errors";
import {
  agentNames,
  applicationNames,
  decideStage,
  planNamesOf,
  readWorkflowRun,
  readWorkflowRuns,
  readWorkflows,
  reasonOf,
  settleAtMost,
} from "./execution-common";
import { joinedList } from "./lists";
import { PROPOSED_AGENTIC_PATHS as P, pathOf } from "./paths";

/**
 * The names that a plan run is shown with. A list that cannot be read is left
 * out.
 */
export const readPlanRunContext = async (): Promise<PlanRunContext> => {
  const [workflows, agents, applications] = await Promise.all([
    joinedList(readWorkflows),
    agentNames(),
    applicationNames(),
  ]);
  return {
    planNames: planNamesOf(workflows),
    agentNames: agents,
    applicationNames: applications,
    workflows:
      workflows != null
        ? new Map<string, ProposedWorkflow>(
            workflows.map((workflow) => [
              workflow.metadata.name ?? "",
              workflow,
            ])
          )
        : undefined,
  };
};

const servedContext = (context: PlanRunContext): PlanRunContext => ({
  ...context,
  stageApproval: capabilities.stageApproval,
});

export interface PlanRunsFilter {
  planId?: EntityId;
  applicationId?: number;
}

/** The Hub has no filter for workflow runs, so the list is filtered here. */
export const getPlanRuns = async (
  { planId, applicationId }: PlanRunsFilter = {},
  context: PlanRunContext | Promise<PlanRunContext> = readPlanRunContext()
): Promise<PlanRun[]> => {
  const [runs, joins] = await Promise.all([readWorkflowRuns(), context]);
  const served = servedContext(joins);
  return runs
    .map((run) => toPlanRun(run, served))
    .filter(
      (run) =>
        (planId == null || run.plan.id === planId) &&
        (applicationId == null || run.application?.id === applicationId)
    );
};

/**
 * The workflow run comes along so that its stage agent runs can be read without
 * reading the run again.
 */
export interface PlanRunRead {
  planRun: PlanRun;
  workflowRun: ProposedWorkflowRun;
}

export const getPlanRun = async (
  name: string,
  context: PlanRunContext | Promise<PlanRunContext> = readPlanRunContext()
): Promise<PlanRunRead> => {
  const [workflowRun, joins] = await Promise.all([
    readWorkflowRun(name),
    context,
  ]);
  return {
    planRun: toPlanRun(workflowRun, servedContext(joins)),
    workflowRun,
  };
};

export type PlanRunDecision = "approve" | "reject";

export interface PlanRunDecisionTarget {
  name: string;
  stageId: EntityId;
}

export interface PlanRunDecisions {
  decided: string[];
  failed: { name: string; reason: string }[];
}

const RUN_WRITES_AT_ONCE = 6;

/**
 * Sends one decision for each plan run, to a Hub that takes them
 * (`stageApproval`).
 */
export const decidePlanRuns = async (
  {
    runs,
    decision,
  }: {
    runs: readonly PlanRunDecisionTarget[];
    decision: PlanRunDecision;
  },
  t: Translate
): Promise<PlanRunDecisions> => {
  const stageOf = new Map(runs.map(({ name, stageId }) => [name, stageId]));
  if (stageOf.size === 0) {
    throw new Error(t("agentic.execution.noPlanRunDecisionPending"));
  }
  const { done, failed } = await eachPlanRun(
    [...stageOf.keys()],
    (name) => decideStage(name, stageOf.get(name) ?? "", decision),
    t
  );
  return { decided: done, failed };
};

/**
 * The controller also stops a run that has not ended. A run that is already
 * gone counts as deleted.
 */
export const deletePlanRun = (name: string): Promise<void> =>
  deleteWorkflowRun(name).catch((error: unknown) => {
    if (isAxiosError(error) && error.response?.status === 404) return;
    throw error;
  });

export interface PlanRunDeletions {
  deleted: string[];
  failed: { name: string; reason: string }[];
}

export const deletePlanRuns = async (
  names: readonly string[],
  t: Translate
): Promise<PlanRunDeletions> => {
  const { done, failed } = await eachPlanRun(names, deletePlanRun, t);
  return { deleted: done, failed };
};

/**
 * Calls `call` for each plan run, whatever the others answer, and returns the
 * names it failed for with the server's reasons. Rejects only when every call
 * failed.
 */
const eachPlanRun = async (
  names: readonly string[],
  call: (name: string) => Promise<void>,
  t: Translate
): Promise<{ done: string[]; failed: { name: string; reason: string }[] }> => {
  const targets = [...new Set(names)];
  const results = await settleAtMost(targets, RUN_WRITES_AT_ONCE, call);
  const failures = results.flatMap((result, index) =>
    result.status === "rejected"
      ? [{ name: targets[index], error: result.reason as unknown }]
      : []
  );
  if (targets.length > 0 && failures.length === targets.length) {
    throw failures[0].error;
  }
  return {
    done: targets.filter(
      (_name, index) => results[index].status === "fulfilled"
    ),
    failed: failures.map(({ name, error }) => ({
      name,
      reason: reasonOf(error, t),
    })),
  };
};

/** The proposed route answers before the controller has stopped the run. */
export const cancelPlanRun = (name: string): Promise<void> =>
  !capabilities.runCancel
    ? Promise.reject(notServed(P.workflowRunCancel, "NotFound"))
    : axios.put(pathOf(P.workflowRunCancel, { name })).then(() => undefined);

export interface PlanRunCancellations {
  canceled: string[];
  failed: { name: string; reason: string }[];
}

export const cancelPlanRuns = async (
  names: readonly string[],
  t: Translate
): Promise<PlanRunCancellations> => {
  const { done, failed } = await eachPlanRun(names, cancelPlanRun, t);
  return { canceled: done, failed };
};
