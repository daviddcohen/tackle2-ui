import { EntityId, PlanRun } from "../../../agentic";
import {
  PlanRunContext,
  toPlanRun,
  toPlanRunBatches,
  toRunApplication,
} from "../../../agentic/adapters";
import { capabilities } from "../../../agentic/capabilities";
import { isTerminalPhase } from "../../agentic/contract";
import type {
  ProposedWorkflow,
  ProposedWorkflowRun,
} from "../../agentic/proposed";
import { deleteWorkflowRun } from "../agent-runs";

import type { Translate } from "./application-migrations";
import { hubCall } from "./errors";
import {
  agentNames,
  applicationNames,
  decideStage,
  planNamesOf,
  planRunNotFound,
  readBatch,
  readWorkflowRuns,
  readWorkflows,
  reasonOf,
} from "./execution-common";
import { joinedList } from "./lists";

// ---------------------------------------------------------------------------
// Plan runs: AgentWorkflowRuns at `/hub/agentic/workflowruns`, one per
// application, no PUT. A plan run is the batch of workflow runs with one
// `konveyor.io/planrun` label (a workflow run without it is a plan run of
// its own); the Hub filters by neither, so lists are filtered here. Plan
// runs read only the workflow runs; the stage AgentRuns (failure reasons,
// times) are read apart (`getPlanRunAgentRuns`), so a run shows without
// them. Joined: plan, agent and application
// names, and the workflow for a run without a stage snapshot. Proposed: the
// run's `displayName`, stage times, `awaitingDecision` (`stageApproval`),
// `commits`, `skills` and the decision route.
// ---------------------------------------------------------------------------

/** The joins of a plan run read; each that fails is left out. */
const runContext = async (): Promise<PlanRunContext> => {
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
    stageApproval: capabilities.stageApproval,
  };
};

const belongsTo = (
  run: ProposedWorkflowRun,
  { planId, applicationId }: { planId?: EntityId; applicationId?: number }
) =>
  (planId == null || run.spec.workflowRef === planId) &&
  (applicationId == null ||
    toRunApplication(run.metadata, run.spec.env)?.id === applicationId);

/**
 * Plan runs, of one plan and of one application when given (an
 * application's plan runs are the batches it is in, with every
 * application of each).
 */
export const getPlanRuns = async (
  planId?: EntityId,
  { applicationId }: { applicationId?: number } = {}
): Promise<PlanRun[]> => {
  const [runs, context] = await Promise.all([
    hubCall(readWorkflowRuns),
    runContext(),
  ]);
  const batches = toPlanRunBatches(runs).filter((batch) =>
    batch.some((run) => belongsTo(run, { planId, applicationId }))
  );
  return batches.map((batch) => toPlanRun(batch, context));
};

export const getPlanRunById = async (runId: EntityId): Promise<PlanRun> => {
  const [batch, context] = await Promise.all([
    hubCall(() => readBatch(runId)),
    runContext(),
  ]);
  if (batch.length === 0) throw planRunNotFound(runId);
  return toPlanRun(batch, context);
};

/**
 * Approves stage `stageId` of a plan run: a decision on every workflow run
 * of the batch whose stage awaits one and has not ended (`stageApproval`),
 * each sent whatever the others answer. Refused, worded with `t`, when no
 * application waits on the stage. When some decisions fail, it rejects
 * with the server's answer if none was taken, else with a message naming
 * the applications approved and those not, with the server's reasons. The
 * Hub advances each; the caller refetches.
 */
export const approveStageRun = async (
  {
    runId,
    stageId,
  }: {
    runId: EntityId;
    stageId: EntityId;
  },
  t: Translate
): Promise<void> => {
  const batch = await hubCall(() => readBatch(runId));
  if (batch.length === 0) throw planRunNotFound(runId);
  const awaiting = batch.filter((run) =>
    run.status?.stages?.some(
      (stage) =>
        stage.name === stageId &&
        stage.awaitingDecision != null &&
        !isTerminalPhase(stage.phase)
    )
  );
  if (awaiting.length === 0) {
    throw new Error(t("agentic.execution.noStageDecisionPending"));
  }
  const results = await Promise.allSettled(
    awaiting.map((run) =>
      decideStage(run.metadata.name ?? "", stageId, "approve")
    )
  );
  const failed = results.flatMap((result, index) =>
    result.status === "rejected"
      ? [{ run: awaiting[index], reason: result.reason as unknown }]
      : []
  );
  if (failed.length === 0) return;
  if (failed.length === awaiting.length) throw failed[0].reason;
  const names = await applicationNames();
  const nameOf = (run: ProposedWorkflowRun) => {
    const application = toRunApplication(run.metadata, run.spec.env);
    return application != null
      ? (names?.get(application.id) ?? `#${application.id}`)
      : (run.metadata.name ?? "");
  };
  throw new Error(
    t("agentic.execution.partialApprove", {
      approved: awaiting
        .filter((run) => !failed.some((failure) => failure.run === run))
        .map(nameOf)
        .join(", "),
      notApproved: failed
        .map(({ run, reason }) =>
          t("agentic.execution.applicationWithReason", {
            name: nameOf(run),
            reason: reasonOf(reason),
          })
        )
        .join("; "),
    })
  );
};

/**
 * Deletes a plan run that has not started: every workflow run of the
 * batch, while none has a start time (the controller has created no
 * AgentRun for any; each waits for its plan to be Ready). Refused, worded
 * with `t`, once one has started, so a run that ran keeps its history.
 * Each delete is sent whatever the others answer; the first failure is
 * the answer.
 */
export const deletePlanRun = async (
  runId: EntityId,
  t: Translate
): Promise<void> => {
  const batch = await hubCall(() => readBatch(runId));
  if (batch.length === 0) throw planRunNotFound(runId);
  if (batch.some((run) => run.status?.startTime)) {
    throw new Error(t("agentic.planRun.deleteStarted"));
  }
  const results = await Promise.allSettled(
    batch.map((run) =>
      hubCall(() => deleteWorkflowRun(run.metadata.name ?? ""))
    )
  );
  const failure = results.find(
    (result): result is PromiseRejectedResult => result.status === "rejected"
  );
  if (failure != null) throw failure.reason;
};
