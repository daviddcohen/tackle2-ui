import { isMockStubEnabled } from "@konveyor-ui/common";
import { ENV } from "@app/env";

/**
 * The features this UI has ahead of the backend. While one is off, the UI hides
 * it and sends none of its fields, as the Hub refuses a field it does not know.
 * A key becomes `true` in the UI release that supports a Hub with that feature.
 */
export interface ProposedCapabilities {
  /**
   * Waits on: `GET /hub/agentic/applicationmigrations` (Hub).
   * Off, the view is composed on the client from the plan runs.
   */
  applicationMigrations: boolean;

  /**
   * Waits on: `GET /hub/agentic/migrationpaths` and
   * `/hub/archetypes/:id/targetprofiles/:profile/workflow` (Hub), and
   * `spec.targetProfile` and `spec.archetype` on AgentWorkflowRun (controller).
   */
  targetProfilePlans: boolean;

  /**
   * Waits on: `/hub/agentic/providers`, the identity kinds
   * `gcp-service-account` and `aws-access-key`, and Gateways filled from the
   * Provider their `konveyor.io/provider` label names (Hub), and the kind
   * `Provider` (controller).
   * Off, models show the provider named in their Gateway, and none can be
   * created.
   */
  providers: boolean;

  /**
   * Waits on: the setting `agentic.gateway.default` (Hub), and
   * `spec.defaultGateway` on AgentRun and AgentWorkflowRun (controller).
   */
  defaultModel: boolean;

  /**
   * Waits on: `/hub/agentic/skillattachments`,
   * `/hub/agentic/skills/:name/attachments` and the `/skills` routes of
   * archetypes, target profiles and applications (Hub), and `spec.skillCards`
   * on AgentWorkflowRun and AgentRun (controller).
   */
  hubScopeSkills: boolean;

  /** Waits on: `AgentRun.spec.skillCards` (controller). */
  agentTestRunAddedSkills: boolean;

  /**
   * Waits on: the env `HARNESS_PUSH=off` in the harness (controller repository).
   * Off, a test run needs a target branch to push to.
   */
  agentTestRunNoPush: boolean;

  /**
   * Waits on: `POST /hub/agentic/workflows/skills/resolve` (Hub).
   * Off, a stage's skills are composed on the client, without those of
   * archetypes, target profiles and applications.
   */
  planSkillResolve: boolean;

  /**
   * Waits on: `GET /hub/agentic/skills/:name/workflows` (Hub).
   * Off, the plans that use a skill are composed on the client.
   */
  skillPlans: boolean;

  /**
   * Waits on: `skills.exclude` on AgentWorkflow stages, `AgentWorkflowRun.spec`
   * and `AgentWorkflowRun.status.stages[]` (controller).
   */
  skillExclusions: boolean;

  /**
   * Waits on: `POST /hub/agentic/workflowruns/:name/stages/:stage/decision`
   * (Hub), and `awaitingDecision` and `approvedAt` on
   * `AgentWorkflowRun.status.stages[]` (controller).
   * Off, an approval is a question in the live session (`liveApprovals`).
   */
  stageApproval: boolean;

  /**
   * Waits on: `GET /hub/agentic/agentruns/:name/logs` (Hub), and saved logs
   * with `AgentRun.status.recording` (controller).
   */
  agentRunLogs: boolean;

  /**
   * Waits on: `GET /hub/agentic/agentruns/:name/transcript` (Hub), and saved
   * transcripts with `AgentRun.status.recording` (controller).
   * Off, a transcript shows only while its run is live.
   */
  agentRunTranscript: boolean;

  /**
   * Waits on: `spec.displayName` and `spec.description` on Agent, Gateway,
   * AgentWorkflow and SkillCollection, `displayName` on a stage of a workflow
   * and of a run, and a Gateway check that ignores them (controller).
   * Off, a name is written only at create. Skills already have both.
   */
  entityDescriptions: boolean;

  /** Waits on: `Agent.spec.capabilities` (controller). */
  agentCapabilities: boolean;

  /** Waits on: `AgentWorkflowRun.status.stages[].commits` (controller). */
  runResults: boolean;

  /** Waits on: `AgentRun.status.skills` (controller). */
  runSkills: boolean;

  /**
   * Waits on: `PUT /hub/agentic/workflowruns/:name/cancel` (Hub), and
   * `spec.cancel` and the `Cancelled` phase on AgentWorkflowRun and AgentRun
   * (controller).
   */
  runCancel: boolean;
}

export type CapabilityKey = keyof ProposedCapabilities;

export interface Capabilities extends Readonly<ProposedCapabilities> {
  readonly liveApprovals: boolean;
}

/**
 * The mock starts only in a development bundle, so a production bundle ignores
 * `MOCK` here too.
 */
const servedByMock =
  process.env.NODE_ENV === "development" &&
  isMockStubEnabled(ENV.MOCK, "agentic-proposed");

/**
 * Read it where the feature renders or is called, not at module load, so that a
 * test can switch a key (`withCapabilities()`).
 */
export const capabilities: Capabilities = {
  applicationMigrations: servedByMock,
  targetProfilePlans: servedByMock,
  providers: servedByMock,
  defaultModel: servedByMock,
  hubScopeSkills: servedByMock,
  agentTestRunAddedSkills: servedByMock,
  agentTestRunNoPush: servedByMock,
  planSkillResolve: servedByMock,
  skillPlans: servedByMock,
  skillExclusions: servedByMock,
  stageApproval: servedByMock,
  agentRunLogs: servedByMock,
  agentRunTranscript: servedByMock,
  entityDescriptions: servedByMock,
  agentCapabilities: servedByMock,
  runResults: servedByMock,
  runSkills: servedByMock,
  runCancel: servedByMock,
  get liveApprovals() {
    return !this.stageApproval;
  },
};
