import { AgentTestRun, AgentTestRunRequest, EntityId } from "../../../agentic";
import {
  isAgentTestRun,
  newTestRunName,
  toAgentRunCreate,
  toAgentTestRun,
} from "../../../agentic/adapters";
import { capabilities } from "../../../agentic/capabilities";

import {
  agentNames,
  applicationNames,
  createAgentRun,
  readAgentRuns,
  skillNames,
} from "./execution-common";

// The agent runs that no plan run created. The Hub has no filter for them, so
// the list is filtered here.

const testRunNames = async () => {
  const [agents, applications, skills] = await Promise.all([
    agentNames(),
    applicationNames(),
    skillNames(),
  ]);
  return { agents, applications, skills };
};

export const getAgentTestRuns = async (
  agentId?: EntityId
): Promise<AgentTestRun[]> => {
  const [runs, names] = await Promise.all([readAgentRuns(), testRunNames()]);
  return runs
    .filter(
      (run) =>
        isAgentTestRun(run) &&
        (agentId == null || run.spec.agentRef === agentId)
    )
    .map((run) => toAgentTestRun(run, names));
};

export const startAgentTestRun = async (
  request: AgentTestRunRequest
): Promise<AgentTestRun> => {
  const created = await createAgentRun(
    toAgentRunCreate(request, newTestRunName(request.agentId), {
      addedSkills: capabilities.agentTestRunAddedSkills,
      noPush: capabilities.agentTestRunNoPush,
    })
  );
  return toAgentTestRun(created, await testRunNames());
};
