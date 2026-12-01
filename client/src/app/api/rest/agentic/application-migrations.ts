import axios from "axios";

import {
  ApplicationMigrationMap,
  EntityId,
  EntityRef,
  NotStartedApplication,
  PartialStartError,
  StartApplicationMigrationsRequest,
  StartApplicationMigrationsResponse,
  StartRefusedError,
  StartedPlanRun,
} from "../../../agentic";
import {
  PreflightReasons,
  StartBlock,
  newPlanRunToken,
  toApplicationMigrationMap,
  toApplicationMigrations,
  toPlanRunBlocker,
  toPlanRunGroups,
  toPreflightBlock,
  toRunApplication,
  toWorkflowRunCreate,
} from "../../../agentic/adapters";
import { capabilities } from "../../../agentic/capabilities";
import { isTerminalPhase } from "../../agentic/contract";
import type { ApplicationMigrationResource } from "../../agentic/proposed";

import { hubCall } from "./errors";
import {
  applicationNames,
  applicationsById,
  createWorkflowRun,
  decideStage,
  executionFields,
  readIdentities,
  readMigrationPaths,
  readWorkflowRuns,
  readWorkflows,
  reasonOf,
} from "./execution-common";
import { joinedList, readAgents } from "./lists";
import { PROPOSED_AGENTIC_PATHS as P } from "./paths";

// ---------------------------------------------------------------------------
// Application migrations: the Hub's aggregate per application
// (`applicationMigrations`), else composed here from the workflow runs (the
// latest per application, by the `konveyor.io/application` label), the
// migration paths (`targetProfilePlans`) and the client preflight. A start
// creates one AgentWorkflowRun per application, one batch per plan (its
// plan and target profile resolved from the migration paths); a decision
// goes to the application's latest workflow run that awaits one
// (`stageApproval`). What the client itself blocks or refuses is worded
// with the caller's `t` (the hooks pass the app's translations).
// ---------------------------------------------------------------------------

/** A translation function: a key and its values to the words shown. */
export type Translate = (
  key: string,
  values?: Record<string, unknown>
) => string;

const preflightReasons =
  (t: Translate): PreflightReasons =>
  (block) => {
    switch (block.kind) {
      case "notConfigured":
        return t("agentic.execution.preflightReason.notConfigured");
      case "inProgress":
        return block.waiting != null
          ? t("agentic.execution.preflightReason.inProgressWaiting", {
              reason: block.waiting,
            })
          : t("agentic.execution.preflightReason.inProgress");
      case "noRepository":
        return t("agentic.execution.preflightReason.noRepository");
      case "unsupportedRepository":
        return t("agentic.execution.preflightReason.unsupportedRepository");
      case "noCredential":
        return t("agentic.execution.preflightReason.noCredential");
      case "noModel":
        return t("agentic.execution.preflightReason.noModel", {
          agent: block.agent,
        });
      case "severalModels":
        return t("agentic.execution.preflightReason.severalModels", {
          agent: block.agent,
          models: block.models.join(", "),
        });
      case "missingParameter":
        return t("agentic.execution.preflightReason.missingParameter", {
          agent: block.agent,
          parameter: block.parameter,
        });
      case "notReady":
        return block.message != null
          ? t("agentic.execution.preflightReason.notReady", {
              reason: block.message,
            })
          : t("agentic.execution.preflightReason.notReadyNoReason");
    }
  };

const composedMigrations = async (
  applicationIds: number[],
  t: Translate
): Promise<ApplicationMigrationMap> => {
  const [runs, migrationPaths, applications, identities, workflows, agents] =
    await Promise.all([
      hubCall(readWorkflowRuns),
      capabilities.targetProfilePlans ? hubCall(readMigrationPaths) : undefined,
      applicationsById(),
      joinedList(readIdentities),
      joinedList(readWorkflows),
      joinedList(readAgents),
    ]);
  return toApplicationMigrations({
    applicationIds,
    runs,
    migrationPaths,
    applications,
    identities,
    workflows:
      workflows && new Map(workflows.map((w) => [w.metadata.name ?? "", w])),
    agents: agents && new Map(agents.map((a) => [a.metadata.name ?? "", a])),
    stageApproval: capabilities.stageApproval,
    reasons: preflightReasons(t),
  });
};

/**
 * The migration views of some applications, keyed by id. Composed, a view
 * always carries a preflight, its reason worded with `t`.
 */
export const getApplicationMigrations = async (
  applicationIds: number[],
  t: Translate
): Promise<ApplicationMigrationMap> => {
  if (!capabilities.applicationMigrations) {
    return composedMigrations(applicationIds, t);
  }
  const resources = await hubCall(() =>
    axios
      .get<ApplicationMigrationResource[]>(P.applicationMigrations, {
        params: { application: applicationIds.join(",") },
      })
      .then(({ data }) => data)
  );
  return toApplicationMigrationMap(resources);
};

const startRefused = async (block: StartBlock, t: Translate) => {
  const { kind, applicationId } = block;
  const name =
    (await applicationNames())?.get(applicationId) ?? `#${applicationId}`;
  return new StartRefusedError(
    { kind, applicationId },
    kind === "needsPick"
      ? t("agentic.execution.startRefused.needsPick", { name })
      : t("agentic.execution.startRefused.noPlan", { name })
  );
};

/** A start that created some workflow runs and not others, worded with `t`. */
const partialStart = async (
  created: StartedPlanRun[],
  notStarted: NotStartedApplication[],
  t: Translate
) => {
  const names = await applicationNames();
  const nameOf = (id: number) => names?.get(id) ?? `#${id}`;
  return new PartialStartError(
    created,
    notStarted,
    t("agentic.execution.partialStart", {
      started: created
        .flatMap(({ applicationIds }) => applicationIds.map(nameOf))
        .join(", "),
      notStarted: notStarted
        .map(({ applicationId, reason }) =>
          t("agentic.execution.applicationWithReason", {
            name: nameOf(applicationId),
            reason,
          })
        )
        .join("; "),
    })
  );
};

/**
 * Refuses a start when a stage Agent of a plan it runs would fail its stage
 * with what the request sets: no Model, or several, and the request sets
 * none; a required parameter without a default the request does not set
 * (`toPlanRunBlocker`). A plan that is not Ready is left to the Hub: its
 * run waits. Reads the plans and the Agents with every proposed capability
 * off; when either cannot be read nothing is refused here, and the Hub
 * answers the start.
 */
const refuseFailingStages = async (
  request: StartApplicationMigrationsRequest,
  planIds: readonly EntityId[],
  t: Translate
) => {
  const [workflows, agents] = await Promise.all([
    joinedList(readWorkflows),
    joinedList(readAgents),
  ]);
  if (workflows == null || agents == null) return;
  const agentsByName = new Map(
    agents.map((agent) => [agent.metadata.name ?? "", agent])
  );
  const inputs = {
    model: request.modelId != null && request.modelId.trim() !== "",
    params: request.params,
  };
  for (const planId of planIds) {
    const workflow = workflows.find(({ metadata }) => metadata.name === planId);
    const blocker =
      workflow != null
        ? toPlanRunBlocker(workflow, agentsByName, inputs)
        : undefined;
    if (blocker != null && blocker.kind !== "notReady") {
      throw new StartRefusedError(
        { ...blocker, planId },
        preflightReasons(t)(toPreflightBlock(blocker))
      );
    }
  }
};

/**
 * Starts the request's applications: one AgentWorkflowRun each, posted in
 * order, those on one plan in one batch (one plan run). An application the
 * server refuses does not stop the others: when some started, the start
 * rejects with a `PartialStartError` naming the plan runs created and the
 * applications not started with the server's reasons; when none did, with
 * the server's first answer. Refused before any
 * write (`StartRefusedError`, its message worded with `t`) when an
 * application has no plan to run or needs a target profile pick
 * (`toPlanRunGroups`), or when a stage Agent of a plan would fail its
 * stage with what the request sets (`refuseFailingStages`). Resolves to the plan runs, named as the Hub names
 * them (else by id).
 */
export const startApplicationMigrations = async (
  request: StartApplicationMigrationsRequest,
  t: Translate
): Promise<StartApplicationMigrationsResponse> => {
  const proposed = executionFields();
  const migrationPaths = capabilities.targetProfilePlans
    ? await hubCall(readMigrationPaths)
    : undefined;
  const resolved = toPlanRunGroups(request, migrationPaths);
  if ("blocked" in resolved) throw await startRefused(resolved.blocked, t);
  await refuseFailingStages(
    request,
    resolved.groups.map(({ planId }) => planId),
    t
  );
  const planRuns: EntityRef[] = [];
  const created: StartedPlanRun[] = [];
  const notStarted: NotStartedApplication[] = [];
  let firstFailure: unknown;
  for (const { planId, applications } of resolved.groups) {
    const planRunId = newPlanRunToken(planId);
    const excludedSkills = request.excludedSkills
      ?.find(({ plan }) => plan.id === planId)
      ?.skills.map(({ id }) => id);
    let name: string | undefined;
    const started: number[] = [];
    for (const { applicationId, targetProfile } of applications) {
      try {
        const run = await hubCall(() =>
          createWorkflowRun(
            toWorkflowRunCreate(
              {
                planRunId,
                workflowRef: planId,
                applicationId,
                targetBranch: request.targetBranch,
                gateway: request.modelId,
                params: request.params,
                targetProfile,
                excludedSkills,
              },
              proposed
            )
          )
        );
        name ??= run.status?.displayName?.trim() || undefined;
        started.push(applicationId);
      } catch (failure) {
        firstFailure ??= failure;
        notStarted.push({ applicationId, reason: reasonOf(failure) });
      }
    }
    if (started.length > 0) {
      created.push({ planRunId, planId, applicationIds: started });
      planRuns.push({ id: planRunId, name: name ?? planRunId });
    }
  }
  if (notStarted.length === 0) return { planRuns };
  // Nothing started: the server's own answer, as for a single application.
  if (created.length === 0) throw firstFailure;
  throw await partialStart(created, notStarted, t);
};

/**
 * Approves or rejects what the application's latest run waits for: the
 * awaiting stage of its latest workflow run with one (`stageApproval`).
 * Refused, with a message worded with `t`, when nothing waits.
 */
export const resolveApplicationMigrationRequest = async (
  {
    applicationId,
    decision,
  }: {
    applicationId: number;
    decision: "approve" | "reject";
  },
  t: Translate
): Promise<void> => {
  const runs = await hubCall(readWorkflowRuns);
  const awaiting = runs
    .filter(
      (run) =>
        toRunApplication(run.metadata, run.spec.env)?.id === applicationId
    )
    .flatMap((run) =>
      (run.status?.stages ?? [])
        .filter(
          (stage) =>
            stage.awaitingDecision != null && !isTerminalPhase(stage.phase)
        )
        .map((stage) => ({ run, stage }))
    )
    .sort((a, b) =>
      (
        b.run.status?.startTime ??
        b.run.metadata.creationTimestamp ??
        ""
      ).localeCompare(
        a.run.status?.startTime ?? a.run.metadata.creationTimestamp ?? ""
      )
    )[0];
  if (awaiting == null) {
    throw new Error(t("agentic.execution.noDecisionPending"));
  }
  await decideStage(
    awaiting.run.metadata.name ?? "",
    awaiting.stage.name,
    decision
  );
};
