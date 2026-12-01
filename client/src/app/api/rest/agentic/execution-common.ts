/**
 * What the execution groups (plans, plan runs, agent test runs, application
 * migrations) share: the lists they read and join, each one request while
 * reads coincide (`sharedList`), the display-name joins, and the proposed
 * fields a write may carry.
 */
import axios, { AxiosError, AxiosHeaders, isAxiosError } from "axios";

import { type EntityId, isAgenticRequestError } from "../../../agentic";
import {
  ApplicationNameIndex,
  type ExecutionFields,
  NameIndex,
  toDisplayName,
  toEntityId,
  toNameIndex,
  toPlanRunId,
  toSkill,
} from "../../../agentic/adapters";
import { capabilities } from "../../../agentic/capabilities";
import type {
  MigrationPathResource,
  ProposedAgentRun,
  ProposedWorkflow,
  ProposedWorkflowRun,
  StageDecisionRequest,
} from "../../agentic/proposed";
import { hub as hubPath } from "../../rest";
import * as hub from "../agent-runs";
import { getApplications } from "../applications";
import { getIdentities } from "../identities";

import { hubCall, toAgenticError } from "./errors";
import { joinedList, readAgents, readSkillCards, sharedList } from "./lists";
import {
  HUB_AGENTIC_PATHS as H,
  PROPOSED_AGENTIC_PATHS as P,
  pathOf,
} from "./paths";
import { proposedFields } from "./proposed-fields";

/** The execution proposed fields a write may carry now (see `proposedFields`). */
export const executionFields = (): ExecutionFields => ({
  ...proposedFields(),
  exclusions: capabilities.skillExclusions,
  targetProfiles: capabilities.targetProfilePlans,
});

export const readWorkflows = (): Promise<ProposedWorkflow[]> =>
  sharedList(`${H.workflows}?filter=managed:true`, hub.getWorkflows);

/** Every AgentWorkflow, unfiltered: for the references an Agent's Delete checks. */
export const readAllWorkflows = (): Promise<ProposedWorkflow[]> =>
  sharedList(H.workflows, hub.getAllWorkflows);

export const readWorkflowRuns = (): Promise<ProposedWorkflowRun[]> =>
  sharedList(H.workflowRuns, hub.getWorkflowRuns);

export const readAgentRuns = (): Promise<ProposedAgentRun[]> =>
  sharedList(H.agentRuns, hub.getAgentRuns);

/** Creates an AgentRun the adapters built (`toAgentRunCreate`). */
export const createAgentRun = (run: ProposedAgentRun) =>
  axios.post<ProposedAgentRun>(H.agentRuns, run).then(({ data }) => data);

/** Creates a workflow run the adapters built (`toWorkflowRunCreate`). */
export const createWorkflowRun = (run: ProposedWorkflowRun) =>
  axios.post<ProposedWorkflowRun>(H.workflowRuns, run).then(({ data }) => data);

/** Every migration path (`targetProfilePlans`). */
export const readMigrationPaths = () =>
  sharedList(P.migrationPaths, () =>
    axios
      .get<MigrationPathResource[]>(P.migrationPaths)
      .then(({ data }) => data)
  );

const readApplications = () =>
  sharedList(hubPath`/applications`, getApplications);

/**
 * Every Hub identity (credential), for the default source credential a run
 * pushes with. A user without access to credentials cannot read them.
 */
export const readIdentities = () =>
  sharedList(hubPath`/identities`, getIdentities);

/** Hub application names by id; undefined when the list cannot be read. */
export const applicationNames = async (): Promise<
  ApplicationNameIndex | undefined
> => {
  const applications = await joinedList(readApplications);
  return applications != null
    ? new Map(applications.map(({ id, name }) => [id, name]))
    : undefined;
};

/** The Hub applications by id, for the client preflight. */
export const applicationsById = async () => {
  const applications = await joinedList(readApplications);
  return applications != null
    ? new Map(applications.map((application) => [application.id, application]))
    : undefined;
};

const named = <T extends { metadata: { name?: string } }>(
  items: readonly T[] | undefined,
  name: (item: T) => string
): NameIndex | undefined =>
  items != null
    ? toNameIndex(
        items.map((item) => ({
          id: toEntityId(item.metadata),
          name: name(item),
        }))
      )
    : undefined;

/** Plan (AgentWorkflow) display names. */
export const planNamesOf = (workflows?: readonly ProposedWorkflow[]) =>
  named(workflows, (workflow) =>
    toDisplayName(workflow.metadata, workflow.spec)
  );

/** Agent display names; undefined when the Agents cannot be read. */
export const agentNames = async () =>
  named(await joinedList(readAgents), (agent) =>
    toDisplayName(agent.metadata, agent.spec)
  );

/** Skill display names; undefined when the SkillCards cannot be read. */
export const skillNames = async () =>
  named(await joinedList(readSkillCards), (card) => toSkill(card).name);

/** The workflow runs of plan run `runId`, in list order. */
export const readBatch = async (
  runId: EntityId
): Promise<ProposedWorkflowRun[]> =>
  (await readWorkflowRuns()).filter((run) => toPlanRunId(run) === runId);

/**
 * The stage AgentRuns a batch names, by name: one read each, in parallel.
 * A run the Hub no longer has (404) is left out.
 */
export const readStageAgentRuns = async (
  batch: readonly ProposedWorkflowRun[]
): Promise<Map<string, ProposedAgentRun>> => {
  const names = [
    ...new Set(
      batch.flatMap((run) =>
        (run.status?.stages ?? []).flatMap(({ agentRunName }) =>
          agentRunName ? [agentRunName] : []
        )
      )
    ),
  ];
  const runs = await Promise.all(
    names.map((name) =>
      hub.getAgentRun(name).catch((error: unknown) => {
        if (isAxiosError(error) && error.response?.status === 404) {
          return undefined;
        }
        throw error;
      })
    )
  );
  return new Map(
    runs.flatMap((run): [string, ProposedAgentRun][] =>
      run != null ? [[toEntityId(run.metadata), run]] : []
    )
  );
};

/** The server's reason for a failed request, as shown. */
export const reasonOf = (failure: unknown): string =>
  isAgenticRequestError(failure) && failure.detail !== ""
    ? failure.detail
    : failure instanceof Error
      ? failure.message
      : String(failure);

/**
 * A 404 for a plan run no workflow run belongs to: the Hub has no route for
 * a batch, so its absence is told the way a missing resource is.
 */
export const planRunNotFound = (runId: EntityId) =>
  toAgenticError(
    new AxiosError(
      `plan run "${runId}" not found`,
      AxiosError.ERR_BAD_REQUEST,
      undefined,
      undefined,
      {
        status: 404,
        statusText: "Not Found",
        data: { error: `plan run "${runId}" not found` },
        headers: {},
        config: { headers: new AxiosHeaders() },
      }
    )
  );

/** A decision on one workflow run's stage (`stageApproval`). */
export const decideStage = (
  workflowRunName: string,
  stageName: string,
  decision: StageDecisionRequest["decision"]
): Promise<void> =>
  hubCall(() =>
    axios
      .post(
        pathOf(P.stageDecision, { name: workflowRunName, stage: stageName }),
        { decision } satisfies StageDecisionRequest
      )
      .then(() => undefined)
  );
