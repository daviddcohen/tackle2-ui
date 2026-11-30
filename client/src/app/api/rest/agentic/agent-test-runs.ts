import { AgentTestRun, AgentTestRunRequest, EntityId } from "../../../agentic";
import {
  isAgentTestRun,
  newTestRunName,
  toAgentRunCreate,
  toAgentTestRun,
} from "../../../agentic/adapters";
import { capabilities } from "../../../agentic/capabilities";

import { FieldPaths, hubCall } from "./errors";
import {
  agentNames,
  applicationNames,
  createAgentRun,
  readAgentRuns,
  skillNames,
} from "./execution-common";

// ---------------------------------------------------------------------------
// Agent test runs: the AgentRuns at `/hub/agentic/agentruns` that no
// workflow run created (no `konveyor.io/agentworkflowrun` label). The Hub
// filters by nothing, so the list is filtered here, by `spec.agentRef`. A
// test run's id is its AgentRun name, which the UI picks
// (`newTestRunName`). `task` is `spec.instructions`; the application is the
// `konveyor.io/application` label and env `APP_ID`; `modelId`,
// `targetBranch` and `params` are `spec.gateway`, env `TARGET_BRANCH` and
// `spec.params`. Joined: agent, application and skill names. Proposed: the
// run's `displayName` (`entityDescriptions`) and the added skills as
// `spec.skillCards` (`agentTestRunAddedSkills`).
// ---------------------------------------------------------------------------

const TEST_RUN_FIELDS: FieldPaths = {
  "spec.instructions": "task",
  "spec.gateway": "modelId",
  "spec.params": "params",
  "spec.skillCards": "addedSkills",
};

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
  const [runs, names] = await Promise.all([
    hubCall(readAgentRuns),
    testRunNames(),
  ]);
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
  const created = await hubCall(
    () =>
      createAgentRun(
        toAgentRunCreate(request, newTestRunName(request.agentId), {
          addedSkills: capabilities.agentTestRunAddedSkills,
        })
      ),
    TEST_RUN_FIELDS
  );
  return toAgentTestRun(created, await testRunNames());
};
