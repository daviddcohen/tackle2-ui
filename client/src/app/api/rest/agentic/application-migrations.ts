import axios, { isAxiosError } from "axios";
import { uniqBy } from "lodash-es";

import {
  ApplicationMigrationMap,
  EntityId,
  NotStartedApplication,
  PartialStartError,
  StartPlanRunsRequest,
  StartPlanRunsResponse,
  StartPlanRunsRun,
  StartedPlanRun,
  agenticErrorReason,
} from "../../../agentic";
import {
  PreflightReasons,
  toApplicationMigrationMap,
  toApplicationMigrations,
  toPlanRunBlocker,
  toPlanRunModels,
  toWorkflowRunCreate,
} from "../../../agentic/adapters";
import { capabilities } from "../../../agentic/capabilities";
import type { ApplicationMigrationResource } from "../../agentic/proposed";
import type { Application, Identity } from "../../models";
import { getApplicationById } from "../applications";

import {
  applicationsById,
  createWorkflowRun,
  executionFields,
  readAllWorkflows,
  readIdentities,
  readMigrationPaths,
  readWorkflowRuns,
  readWorkflows,
  reasonOf,
  settleAtMost,
} from "./execution-common";
import { joinedList, readAllAgents } from "./lists";
import { getModels } from "./models";
import { PROPOSED_AGENTIC_PATHS as P } from "./paths";

export type Translate = (
  key: string,
  values?: Record<string, unknown>
) => string;

export const preflightReasons =
  (t: Translate): PreflightReasons =>
  (block) => {
    switch (block.kind) {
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
        return t("agentic.execution.preflightReason.noModel");
      case "modelsUnread":
        return t("agentic.agent.modelsUnavailable");
      case "missingParameter":
        return t("agentic.execution.preflightReason.missingParameter", {
          agent: block.agent.name,
          parameter: block.parameter,
        });
      case "notReady":
        return block.message != null
          ? t("agentic.execution.preflightReason.notReady", {
              // The translated sentence goes on after the Hub's message.
              reason: block.message.replace(/\.\s*$/, ""),
            })
          : t("agentic.execution.preflightReason.notReadyNoReason");
    }
  };

/** Lets the caller read the applications and identities from its own cache. */
export interface MigrationReads {
  applications?: () => Promise<Application[]>;
  identities?: () => Promise<Identity[]>;
}

const composedMigrations = async (
  applicationIds: number[],
  t: Translate,
  reads: MigrationReads
): Promise<ApplicationMigrationMap> => {
  // Only the runs are required: another list that cannot be read leaves its
  // part of the view out.
  const [
    runs,
    migrationPaths,
    applications,
    identities,
    workflows,
    agents,
    models,
  ] = await Promise.all([
    readWorkflowRuns(),
    capabilities.targetProfilePlans
      ? joinedList(readMigrationPaths)
      : undefined,
    applicationsById(reads.applications),
    joinedList(reads.identities ?? readIdentities),
    joinedList(readWorkflows),
    capabilities.targetProfilePlans ? joinedList(readAllAgents) : undefined,
    capabilities.targetProfilePlans
      ? joinedList(() => getModels(t))
      : undefined,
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
    models,
    stageApproval: capabilities.stageApproval,
    reasons: preflightReasons(t),
  });
};

/**
 * The migration views of the applications, by id. `all` says the ids are the
 * whole inventory, so that the request does not list thousands of them.
 */
export const getApplicationMigrations = async (
  applicationIds: number[],
  t: Translate,
  { all = false, reads = {} }: { all?: boolean; reads?: MigrationReads } = {}
): Promise<ApplicationMigrationMap> => {
  if (!capabilities.applicationMigrations) {
    return composedMigrations(applicationIds, t, reads);
  }
  const resources = await axios
    .get<ApplicationMigrationResource[] | null>(P.applicationMigrations, {
      params: all ? undefined : { application: applicationIds.join(",") },
    })
    .then(({ data }) => data);
  return toApplicationMigrationMap(resources);
};

/**
 * The plans whose runs would fail at once, each with its reason. The Hub does
 * not check them when a run is created.
 */
const refusedPlans = async (
  runs: readonly StartPlanRunsRun[],
  t: Translate
): Promise<Map<EntityId, string>> => {
  const refused = new Map<EntityId, string>();
  const [workflows, agents, models] = await Promise.all([
    joinedList(readAllWorkflows),
    joinedList(readAllAgents),
    joinedList(() => getModels(t)),
  ]);
  if (workflows == null) return refused;
  const workflowsByName = new Map(
    workflows.map((workflow) => [workflow.metadata.name ?? "", workflow])
  );
  const agentsByName = new Map(
    agents?.map((agent) => [agent.metadata.name ?? "", agent])
  );
  // The runs of one plan all name the same model.
  for (const { planId, model } of uniqBy(runs, "planId")) {
    const workflow = workflowsByName.get(planId);
    if (workflow == null) {
      refused.set(planId, t("agentic.execution.startPlanGone"));
      continue;
    }
    const blocker = toPlanRunBlocker(workflow, agentsByName, models);
    const options = toPlanRunModels(workflow, agentsByName, models);
    // Without the models it is not known that one is wrong.
    const isWrongModel =
      models != null && options?.every(({ id }) => id !== model?.id);
    if (isWrongModel && model != null) {
      refused.set(
        planId,
        t("agentic.execution.startModelUnusable", { model: model.name })
      );
    } else if (
      blocker?.kind === "missingParameter" ||
      blocker?.kind === "noModel"
    ) {
      refused.set(planId, preflightReasons(t)(blocker));
    } else if (isWrongModel) {
      refused.set(planId, t("agentic.agent.selectModel"));
    }
  }
  return refused;
};

/** A start on a whole inventory must not send hundreds of requests at once. */
const STARTS_AT_ONCE = 8;

/** The Hub itself did not answer, so the run may have been created. */
const isOutcomeUnknown = (failure: unknown) =>
  agenticErrorReason(failure) === "Unavailable";

const isApplicationGone = (applicationId: number) =>
  getApplicationById(applicationId).then(
    () => false,
    (error: unknown) => isAxiosError(error) && error.response?.status === 404
  );

/**
 * Starts one run per application, each of its own plan. A run that cannot
 * start does not stop the others: the call then rejects with a
 * `PartialStartError`, which lists what started and what did not.
 */
export const startPlanRuns = async (
  request: StartPlanRunsRequest,
  t: Translate,
  {
    onProgress,
  }: {
    onProgress?: (done: number, total: number) => void;
  } = {}
): Promise<StartPlanRunsResponse> => {
  const proposed = executionFields();
  const refused = await refusedPlans(request.runs, t);
  const toCreate = request.runs.filter(({ planId }) => !refused.has(planId));
  const total = request.runs.length;
  let done = total - toCreate.length;
  if (done > 0) onProgress?.(done, total);
  const settled = () => onProgress?.(++done, total);
  const outcomes = await settleAtMost(
    toCreate,
    STARTS_AT_ONCE,
    async ({
      applicationId,
      planId,
      targetBranch,
      targetProfile,
      archetype,
      excludedSkills,
      model,
    }) => {
      try {
        // The Hub would create a run for a deleted application, and that run
        // would fail.
        if (await isApplicationGone(applicationId)) return undefined;
        return await createWorkflowRun(
          toWorkflowRunCreate(
            {
              workflowRef: planId,
              applicationId,
              targetBranch,
              startLabel: request.startId,
              excludedSkills: excludedSkills?.map(({ id }) => id),
              targetProfile,
              archetype,
              gateway: model?.id,
            },
            proposed
          )
        );
      } finally {
        settled();
      }
    }
  );
  const created: StartedPlanRun[] = [];
  const notStarted: NotStartedApplication[] = [];
  let next = 0;
  request.runs.forEach(({ applicationId, planId }) => {
    const refusal = refused.get(planId);
    if (refusal != null) {
      notStarted.push({ applicationId, reason: refusal });
      return;
    }
    const outcome = outcomes[next++];
    if (outcome.status === "fulfilled" && outcome.value != null) {
      created.push({ name: outcome.value.metadata.name ?? "", applicationId });
    } else if (outcome.status === "fulfilled") {
      notStarted.push({
        applicationId,
        reason: t("message.applicationNotFound"),
        isApplicationGone: true,
      });
    } else {
      const reason = reasonOf(outcome.reason, t);
      notStarted.push(
        isOutcomeUnknown(outcome.reason)
          ? {
              applicationId,
              reason: t("agentic.execution.startOutcomeUnknown", { reason }),
              isOutcomeUnknown: true,
            }
          : { applicationId, reason }
      );
    }
  });
  if (notStarted.length === 0) {
    return { planRuns: created.map(({ name }) => name) };
  }
  throw new PartialStartError(
    created,
    notStarted,
    `${notStarted.length} of ${request.runs.length} applications not started`
  );
};
