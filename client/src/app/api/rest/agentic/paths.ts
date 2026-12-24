// Written out: importing `hub` from "../../rest" would close an import cycle.
const HUB = "/hub";
const AGENTIC = `${HUB}/agentic`;

/** The routes the Hub serves: a list, and one resource at `<path>/:name`. */
export const HUB_AGENTIC_PATHS = {
  agents: `${AGENTIC}/agents`,
  skills: `${AGENTIC}/skills`,
  skillCollections: `${AGENTIC}/skillcollections`,
  gateways: `${AGENTIC}/gateways`,
  agentRuns: `${AGENTIC}/agentruns`,
  workflows: `${AGENTIC}/workflows`,
  workflowRuns: `${AGENTIC}/workflowruns`,
} as const;

/** Routes no Hub serves yet, each called only while its capability is on. */
export const PROPOSED_AGENTIC_PATHS = {
  providers: `${AGENTIC}/providers`,
  provider: `${AGENTIC}/providers/:name`,
  providerModels: `${AGENTIC}/providers/:name/models`,
  defaultGateway: `${HUB}/settings/agentic.gateway.default`,
  skillWorkflows: `${AGENTIC}/skills/:name/workflows`,
  skillAttachments: `${AGENTIC}/skillattachments`,
  skillCardAttachments: `${AGENTIC}/skills/:name/attachments`,
  archetypeSkills: `${HUB}/archetypes/:id/skills`,
  targetProfileSkills: `${HUB}/archetypes/:id/targetprofiles/:profile/skills`,
  applicationSkills: `${HUB}/applications/:id/skills`,
  workflowSkillsResolve: `${AGENTIC}/workflows/skills/resolve`,
  migrationPaths: `${AGENTIC}/migrationpaths`,
  targetProfileWorkflow: `${HUB}/archetypes/:id/targetprofiles/:profile/workflow`,
  stageDecision: `${AGENTIC}/workflowruns/:name/stages/:stage/decision`,
  workflowRunCancel: `${AGENTIC}/workflowruns/:name/cancel`,
  applicationMigrations: `${AGENTIC}/applicationmigrations`,
  agentRunLogs: `${AGENTIC}/agentruns/:name/logs`,
  agentRunTranscript: `${AGENTIC}/agentruns/:name/transcript`,
} as const;

export const pathOf = (
  template: string,
  params: Readonly<Record<string, string | number>>
) =>
  template.replace(/:([A-Za-z]+)/g, (_, key: string) => {
    const value = params[key];
    if (value == null) throw new Error(`${template}: no value for :${key}`);
    return encodeURIComponent(String(value));
  });
