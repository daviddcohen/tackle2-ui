import axios, { AxiosResponse, isAxiosError } from "axios";

import { readAgenticError } from "../../../agentic";
import {
  ApplicationNameIndex,
  type ExecutionFields,
  NameIndex,
  toDisplayName,
  toEntityId,
  toNameIndex,
  toSkill,
} from "../../../agentic/adapters";
import { capabilities } from "../../../agentic/capabilities";
import { isTerminalPhase } from "../../agentic/contract";
import type {
  MigrationPathResource,
  ProposedAgentRun,
  ProposedWorkflow,
  ProposedWorkflowRun,
  StageDecisionRequest,
} from "../../agentic/proposed";
import type { Application } from "../../models";
import { hub as hubPath } from "../../rest";
import * as hub from "../agent-runs";
import { getApplications } from "../applications";
import { getIdentities } from "../identities";

import type { Translate } from "./application-migrations";
import {
  finalRead,
  joinedList,
  readAgents,
  readSkillCards,
  sharedList,
} from "./lists";
import {
  HUB_AGENTIC_PATHS as H,
  PROPOSED_AGENTIC_PATHS as P,
  pathOf,
} from "./paths";

export const executionFields = (): ExecutionFields => ({
  entityDescriptions: capabilities.entityDescriptions,
  exclusions: capabilities.skillExclusions,
  targetProfiles: capabilities.targetProfilePlans,
});

export const readWorkflows = (): Promise<ProposedWorkflow[]> =>
  sharedList(`${H.workflows}?filter=managed:true`, hub.getWorkflows);

/**
 * Also the workflows that the plans page leaves out, for a check that must see
 * all of them.
 */
export const readAllWorkflows = (): Promise<ProposedWorkflow[]> =>
  sharedList(H.workflows, hub.getAllWorkflows);

export const readWorkflowRuns = (): Promise<ProposedWorkflowRun[]> =>
  sharedList(H.workflowRuns, hub.getWorkflowRuns);

export const readWorkflowRun = (name: string): Promise<ProposedWorkflowRun> =>
  hub.getWorkflowRun(name);

export const readAgentRuns = (): Promise<ProposedAgentRun[]> =>
  sharedList(H.agentRuns, hub.getAgentRuns);

export const createAgentRun = (run: ProposedAgentRun) =>
  axios.post<ProposedAgentRun>(H.agentRuns, run).then(({ data }) => data);

export const createWorkflowRun = (run: ProposedWorkflowRun) =>
  axios.post<ProposedWorkflowRun>(H.workflowRuns, run).then(({ data }) => data);

export const readMigrationPaths = () =>
  sharedList(P.migrationPaths, () =>
    axios
      .get<MigrationPathResource[]>(P.migrationPaths)
      .then(({ data }) => data)
  );

const readApplications = () =>
  sharedList(hubPath`/applications`, getApplications);

/** A user without access to credentials cannot read these. */
export const readIdentities = () =>
  sharedList(hubPath`/identities`, getIdentities);

export const applicationNames = async (): Promise<
  ApplicationNameIndex | undefined
> => {
  const applications = await joinedList(readApplications);
  return applications != null
    ? new Map(applications.map(({ id, name }) => [id, name]))
    : undefined;
};

export const applicationsById = async (
  read: () => Promise<Application[]> = readApplications
) => {
  const applications = await joinedList(read);
  return applications != null
    ? new Map(applications.map((application) => [application.id, application]))
    : undefined;
};

export const named = <T extends { metadata: { name?: string } }>(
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

export const planNamesOf = (workflows?: readonly ProposedWorkflow[]) =>
  named(workflows, (workflow) =>
    toDisplayName(workflow.metadata, workflow.spec)
  );

export const agentNames = async (read = readAgents) =>
  named(await joinedList(read), (agent) =>
    toDisplayName(agent.metadata, agent.spec)
  );

export const skillNames = async () =>
  named(await joinedList(readSkillCards), (card) => toSkill(card).name);

const AGENT_RUN_READS_AT_ONCE = 6;

/**
 * Runs `map` for each item, at most `limit` at a time. Results are in item
 * order.
 */
export const settleAtMost = async <T, R>(
  items: readonly T[],
  limit: number,
  map: (item: T) => Promise<R>
): Promise<PromiseSettledResult<R>[]> => {
  const results: PromiseSettledResult<R>[] = [];
  // The workers share one iterator, so each takes the next free item.
  const queue = items.entries();
  const work = async () => {
    for (const [index, item] of queue) {
      [results[index]] = await Promise.allSettled([map(item)]);
    }
  };
  await Promise.all(Array.from({ length: limit }, work));
  return results;
};

/** The controller writes nothing more to an AgentRun with a completion time. */
const hasEnded = (run: ProposedAgentRun | undefined) =>
  run != null &&
  isTerminalPhase(run.status?.phase) &&
  run.status?.completionTime != null;

/**
 * Reads the agent runs of a run's stages. One that has ended is read only once
 * (`finalRead`), and one that the Hub no longer has is left out.
 */
export const readStageAgentRuns = async (
  run: ProposedWorkflowRun
): Promise<Map<string, ProposedAgentRun>> => {
  const names = [
    ...new Set(
      (run.status?.stages ?? []).flatMap(({ agentRunName }) =>
        agentRunName ? [agentRunName] : []
      )
    ),
  ];
  const reads = await settleAtMost(names, AGENT_RUN_READS_AT_ONCE, (name) =>
    finalRead(
      `${H.agentRuns}/${name}`,
      () =>
        hub.getAgentRun(name).catch((error: unknown) => {
          if (isAxiosError(error) && error.response?.status === 404) {
            return undefined;
          }
          throw error;
        }),
      hasEnded
    )
  );
  return new Map(
    reads.flatMap((read): [string, ProposedAgentRun][] => {
      if (read.status === "rejected") throw read.reason;
      return read.value != null
        ? [[toEntityId(read.value.metadata), read.value]]
        : [];
    })
  );
};

/** A gateway's HTML error page says nothing a person can read. */
const hasReadableBody = ({ data, headers }: AxiosResponse) =>
  typeof data === "string"
    ? data.trim() !== "" &&
      /^text\/plain\b/i.test(String(headers["content-type"] ?? ""))
    : typeof data === "object" && data != null;

/**
 * The server's reason, or the HTTP status when the answer has none that a
 * person can read.
 */
export const reasonOf = (failure: unknown, t: Translate): string => {
  const response = isAxiosError(failure) ? failure.response : undefined;
  if (response != null && !hasReadableBody(response)) {
    return t("agentic.execution.httpStatus", {
      status: `${response.status} ${response.statusText ?? ""}`.trim(),
    });
  }
  return (
    readAgenticError(failure)?.detail ||
    (failure instanceof Error ? failure.message : String(failure))
  );
};

export const decideStage = (
  workflowRunName: string,
  stageName: string,
  decision: StageDecisionRequest["decision"]
): Promise<void> =>
  axios
    .post(
      pathOf(P.stageDecision, { name: workflowRunName, stage: stageName }),
      { decision } satisfies StageDecisionRequest
    )
    .then(() => undefined);
