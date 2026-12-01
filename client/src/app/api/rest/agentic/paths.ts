import { EntityId } from "../../../agentic";

// The Hub prefix written out: importing `hub` from "../../rest" would close
// an import cycle (rest.ts re-exports ./rest/agent-runs, which reads these
// paths when it loads), and a module that loads this file first would see
// them undefined.
const HUB = "/hub";
const AGENTIC = `${HUB}/agentic`;

export const id = (value: EntityId) => encodeURIComponent(value);

/**
 * The agentic routes the Hub serves today (tackle2-hub
 * `internal/api/agentic.go` `AddRoutes`): each is a list (GET, POST) and
 * `<path>/:name` (GET, PUT, DELETE) of a konveyor.io/v1alpha1 resource.
 * `api/rest/agent-runs.ts` calls them; the mock and the test stubs serve
 * them from here. A workflow run or an agent run has no PUT.
 */
export const HUB_AGENTIC_PATHS = {
  agents: `${AGENTIC}/agents`,
  skills: `${AGENTIC}/skills`,
  skillCollections: `${AGENTIC}/skillcollections`,
  gateways: `${AGENTIC}/gateways`,
  agentRuns: `${AGENTIC}/agentruns`,
  workflows: `${AGENTIC}/workflows`,
  workflowRuns: `${AGENTIC}/workflowruns`,
} as const;

/**
 * Routes the UI calls only while their capability is on (`capabilities.ts`).
 * No Hub serves them yet: they are the proposed contract, served by the
 * development mock (`MOCK=stub`, or `MOCK=stub=agentic-proposed` next to a
 * real Hub). Templates name their parameters (`:name` is a resource name,
 * `:id` a Hub id); fill them with `pathOf`. Wire types are in
 * `api/agentic/proposed.ts`.
 */
export const PROPOSED_AGENTIC_PATHS = {
  /**
   * Model providers (`providers`), with the semantics of every agentic
   * resource (`crd/hub-resource.ts` in the mock).
   * - GET: `ProviderResource[]`.
   * - POST `ProviderResource` (`metadata.name` and `spec`): 201 with the
   *   created `ProviderResource`.
   */
  providers: `${AGENTIC}/providers`,
  /**
   * One model provider (`providers`).
   * - GET: `ProviderResource`, 404 when unknown.
   * - PUT `{ metadata, spec }`: 204; the spec is replaced, as on every
   *   agentic resource.
   * - DELETE: 204.
   */
  provider: `${AGENTIC}/providers/:name`,
  /**
   * The models a provider's endpoint offers (`providers`).
   * - GET: `ProviderModel[]`, from the provider's model listing.
   */
  providerModels: `${AGENTIC}/providers/:name/models`,
  /**
   * The organization default Gateway (`defaultModel`), a Hub setting.
   * - GET: the Gateway name as a JSON string, `""` when none is set (a 404
   *   reads the same).
   * - PUT a JSON string (the Gateway name): 204. The Hub's settings PUT
   *   answers 404 for a key it does not hold and the UI never POSTs, so the
   *   Hub seeds the key as `""` in a migration, as it seeds every setting
   *   the UI writes. The route does not check that the Gateway exists.
   */
  defaultGateway: `${HUB}/settings/agentic.gateway.default`,
  /**
   * The migration plans that use a skill (`skillPlans`).
   * - GET: `SkillWorkflows`, the plans (AgentWorkflows) whose resolved
   *   skills include the SkillCard, with where each stage gets it from;
   *   404 when the SkillCard is unknown.
   */
  skillWorkflows: `${AGENTIC}/skills/:name/workflows`,
  /**
   * Every attachment of a skill to an archetype, a target profile or an
   * application (`hubScopeSkills`).
   * - GET: `SkillAttachment[]`.
   */
  skillAttachments: `${AGENTIC}/skillattachments`,
  /**
   * The archetypes, target profiles and applications one skill is attached
   * to (`hubScopeSkills`).
   * - PUT `SkillAttachmentsRequest`: 204; replaces the skill's attachments.
   */
  skillCardAttachments: `${AGENTIC}/skills/:name/attachments`,
  /**
   * The skills attached to an archetype (`hubScopeSkills`), modeled on
   * `PUT /hub/applications/:id/tags`.
   * - PUT `AttachedSkillsRequest`: 204; replaces the set.
   */
  archetypeSkills: `${HUB}/archetypes/:id/skills`,
  /**
   * The skills attached to one target profile of an archetype
   * (`hubScopeSkills`).
   * - PUT `AttachedSkillsRequest`: 204; replaces the set.
   */
  targetProfileSkills: `${HUB}/archetypes/:id/targetprofiles/:profile/skills`,
  /**
   * The skills attached to an application (`hubScopeSkills`).
   * - PUT `AttachedSkillsRequest`: 204; replaces the set.
   */
  applicationSkills: `${HUB}/applications/:id/skills`,
  /**
   * The skills a draft workflow resolves to, per stage and for every stage,
   * with where each comes from (`planSkillResolve`). Reads only.
   * - POST `WorkflowSkillsResolveRequest` (`ResolvePlanSkillsRequest`:
   *   stage Agent names, target profile and application Hub ids, excluded
   *   SkillCard names; not a workflow spec): 200 with
   *   `WorkflowSkillsResolution` (`SkillsByStage`, `stages` and
   *   `everyStage`). A stage with no `name` answers `""`. An Agent,
   *   application or target profile that is unknown adds no skills. 400 for
   *   a malformed body or a target profile pick outside the application's
   *   archetypes.
   */
  workflowSkillsResolve: `${AGENTIC}/workflows/skills/resolve`,
  /**
   * Every target profile of every archetype, with the workflow it uses and
   * the archetype's applications (`targetProfilePlans`).
   * - GET: `MigrationPathResource[]`, in archetype then target profile
   *   order.
   */
  migrationPaths: `${AGENTIC}/migrationpaths`,
  /**
   * The workflow one target profile of an archetype uses
   * (`targetProfilePlans`).
   * - PUT `TargetProfileWorkflowRequest`: 204; 400 for an empty or missing
   *   `name`; 404 when the archetype, the target profile (of that archetype)
   *   or the workflow is unknown.
   */
  targetProfileWorkflow: `${HUB}/archetypes/:id/targetprofiles/:profile/workflow`,
  /**
   * A decision on a workflow run stage that waits after it succeeded
   * (`stageApproval`, a gate after the stage). `:stage` is
   * `status.stages[].name`; the decision applies to that workflow run only.
   * - POST `StageDecisionRequest`: 204; approve starts the next stage or
   *   completes the run, reject fails the stage and the run. The same
   *   decision again is 204; 409 when the stage never waited or was decided
   *   the other way; 404 for an unknown run or stage; 400 for any other
   *   decision.
   */
  stageDecision: `${AGENTIC}/workflowruns/:name/stages/:stage/decision`,
  /**
   * The migration view of applications, aggregated by the Hub
   * (`applicationMigrations`).
   * - GET `?application=1,2`: `ApplicationMigrationResource[]`, one per
   *   application asked for that the Hub knows (none asked: `[]`). Plan
   *   runs are batch ids, plans are AgentWorkflow names, and
   *   `preflightReason` is shown as served, not translated.
   */
  applicationMigrations: `${AGENTIC}/applicationmigrations`,
  /**
   * One container's log of an agent run, live from the pod and saved once
   * the run ends (`agentRunLogs`).
   * - GET `?container=&offset=`: `container` is one of
   *   `AGENT_RUN_CONTAINERS` (`skill-loader`, `agent`), `agent` when
   *   absent. `text/plain`, the log from byte `offset` on (it may start
   *   mid-character), with `X-Log-Source: live` or `saved` (saved: the run
   *   ended and the log is whole). An offset at or past the end answers an
   *   empty body; 400 for a malformed offset; 404 for an unknown run or
   *   container, and while the container has written nothing.
   */
  agentRunLogs: `${AGENTIC}/agentruns/:name/logs`,
  /**
   * The recorded transcript of an agent run (`agentRunTranscript`).
   * - GET `?offset=`: `application/x-ndjson`, the recorded lines from line
   *   `offset` on, with the recording status in `X-Transcript-Status`
   *   (`recording`, `complete`, `incomplete`, `skipped`; another value
   *   reads as `incomplete`) and `X-Transcript-Skip-Reason`
   *   (`RECORDING_SKIP_REASONS`). A skipped run answers 200 with no lines,
   *   its status and reason. 404 for an unknown run, and until the recorder
   *   has created the run's directory; 400 for a malformed offset; an
   *   offset at or past the end answers no lines.
   */
  agentRunTranscript: `${AGENTIC}/agentruns/:name/transcript`,
} as const;

/**
 * A route template with its parameters filled in, each URL-encoded:
 * `pathOf(PROPOSED_AGENTIC_PATHS.provider, { name: "anthropic" })`.
 */
export const pathOf = (
  template: string,
  params: Readonly<Record<string, string | number>>
) =>
  template.replace(/:([A-Za-z]+)/g, (_, key: string) => {
    const value = params[key];
    if (value == null) throw new Error(`${template}: no value for :${key}`);
    return encodeURIComponent(String(value));
  });
