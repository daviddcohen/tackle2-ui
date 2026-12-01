import { isMockStubEnabled } from "@konveyor-ui/common";
import { ENV } from "@app/env";

/**
 * The agentic features the UI supports ahead of the backend.
 *
 * Everything the Hub and the agentic controller serve today has no entry
 * here: it is gated only by `isAgenticEnabled`. Each entry below names a
 * feature that waits on a backend piece. While it is off, the UI hides the
 * feature's actions and inputs, never sends its proposed fields (the Hub
 * decodes requests strictly, `internal/api/base.go` `BindJSON`), and hides
 * whatever would have no source on any object: a section, a column or a
 * single fact. "Unavailable" (`EmptyTextMessage`), never "None" or "0", is
 * for a fact some objects have and this one lacks, or a read that failed.
 *
 * The map is static and release-coupled: when the backend ships a piece,
 * its entry becomes `true` in the UI release that supports that backend.
 *
 * Backend references are to konveyor/tackle2-hub (`hub`) at 6c94cb5c and
 * konveyor/agentic-controller (`controller`) at cdded34c (main, November
 * 2026).
 */
export interface ProposedCapabilities {
  /**
   * The per-application migration view served by the Hub: the inventory
   * Migration column and its filters, the "need action" alert, the
   * application Migration and Plan runs tabs, and the run dialog's
   * readiness.
   *
   * Off: the view is composed on the client from the AgentWorkflowRuns list
   * (the latest run per application, by the `konveyor.io/application` label)
   * and the client preflight (`applicationRunBlocker`, and the plan's
   * `runBlocker` on an application's default plan); the run dialog checks
   * the target branch with `targetBranchBlocker`. Fields only the aggregate
   * can serve are left out.
   *
   * Waits on: a Hub aggregate route (proposed
   * `GET /hub/agentic/applicationmigrations`), or at least an
   * `application:<id>` filter on the `workflowruns` and `agentruns` lists,
   * the same mechanism `konveyor/tackle2-hub` PR 1186 added for `managed`. The Hub has neither
   * (`internal/api/agentic.go` `AddRoutes`).
   */
  applicationMigrations: boolean;

  /**
   * The migration plan a target profile uses: assigning a plan to a target
   * profile, the plan shown on target profiles (archetype drawer, target
   * profiles page), the plans list Target profiles column, a plan's migration
   * paths and application impact, a plan run's target profiles, and starting
   * a run with the recommended plan.
   *
   * Off: assignment actions and the plans list column are hidden, and so
   * are the Migration tab's Target profile fact and the plan page's Target
   * profiles and Applications facts; a run needs an explicit plan.
   *
   * Waits on: a workflow reference on the Hub TargetProfile and the API to
   * set it. Today it has only `name`, `generators` and `analysisProfile`
   * (hub `shared/api/archetype.go` `TargetProfile`).
   */
  targetProfilePlans: boolean;

  /**
   * Model providers as their own resource: the Providers page, route and
   * navigation entry, the Models empty state's "Go to providers" step, and
   * the Model form's provider picker and available-models lookup.
   *
   * Off: the Providers page and its navigation entry are not registered and
   * the Models empty state offers no "Go to providers"; the Model form shows
   * the provider read-only, named from a fixed catalog kept in the UI (the
   * endpoint and credential that must match it stay as they are on the
   * Gateway), and a free-text model id.
   *
   * Waits on: a Provider resource with an available-models probe, or a
   * product decision that the fixed catalog is final. `GatewaySpec.provider`
   * is a free string that the controller only normalizes (lowercase, `-` to
   * `_`, `internal/controller/gateway_controller.go` `normalizeProvider`),
   * and the Gateway verification Job checks only reachability. With this
   * on, the UI writes the Provider's name to `GatewaySpec.provider`, which
   * the backend must resolve to the runtime id from the Provider's type
   * (`docs/agentic-handoff.md` section 5, Provider types).
   */
  providers: boolean;

  /**
   * An organization default Model: the Set default action and Default label
   * on Models, and the agent form preselecting the default.
   *
   * Off: Set default and the Default label are hidden; the agent form
   * preselects no Model.
   *
   * Waits on: a stored default (the Hub setting
   * `/settings/agentic.gateway.default`, seeded as `""` by a Hub migration
   * because the UI only PUTs it) and a consumer that applies it to runs. Today
   * a run without `spec.gateway` gets only the Agent's single declared gateway
   * (controller `internal/controller/agentrun_controller.go`
   * `validateGateway`).
   */
  defaultModel: boolean;

  /**
   * Creating a Model from the UI, which needs its credential stored as the
   * Kubernetes Secret that `GatewaySpec.credentialRef` points at.
   *
   * Off: Create model is hidden; editing a Model keeps its existing
   * `credentialRef`.
   *
   * Waits on: a Hub endpoint that turns a Hub identity into that Secret.
   * The Hub has none (`internal/api/agentic.go` `AddRoutes`).
   */
  modelCredentials: boolean;

  /**
   * Skills attached to archetypes, target profiles and applications: the
   * skill form's scope pickers, Manage skills on archetypes, target profiles
   * and the application Skills tab, and the matching usage rows.
   *
   * Off: the pickers, Manage skills, the archetype drawer's Skills fact and
   * the pages that show Hub-scope skills are hidden. Skills attached to
   * Agents are supported.
   *
   * Waits on: a Hub relation from SkillCard to archetype, target profile and
   * application, used when stage AgentRuns are assembled. None of the three
   * Hub resources has one.
   */
  hubScopeSkills: boolean;

  /**
   * Extra skills for one agent test run (Added skills in the Test agent
   * modal).
   *
   * Off: Added skills is hidden; a test run uses the Agent's own skills.
   *
   * Waits on: a run-level skill list on AgentRun. `AgentRunSpec` takes the
   * Agent's skills as they are and has no skills field of its own
   * (controller `api/v1alpha1/agentrun_types.go`).
   */
  agentTestRunAddedSkills: boolean;

  /**
   * Resolving which skills each stage of a plan gets: the plan wizard Skills
   * step, Skills by stage on a plan, and the run dialog's skills preview.
   *
   * Off: the wizard Skills step and its Excluded skills review line, and
   * Skills by stage on a plan, are hidden. The run dialog's Review skills by
   * stage is hidden too unless `applicationMigrations` reports the skills.
   *
   * Waits on: a dry-run resolve over a draft workflow (proposed
   * `POST /hub/agentic/workflows/skills/resolve`) that answers the skills per
   * stage with their origins.
   */
  planSkillResolve: boolean;

  /**
   * The migration plans that use a skill ("Used in migration plans" on the
   * skill Usage tab).
   *
   * Off: that section is hidden and the route is not requested.
   *
   * Waits on: a route keyed by skill (proposed
   * `GET /hub/agentic/skills/:name/workflows`), or the resolve route of
   * `planSkillResolve`.
   */
  skillPlans: boolean;

  /**
   * Excluding skills from a plan stage or a run: the exclusion checkboxes in
   * the plan wizard and the run dialog, and excluded skills on plans and
   * plan runs.
   *
   * Off: the checkboxes are hidden and no exclusion is written.
   *
   * Waits on: `skills.exclude[]` on `AgentWorkflowStage`, which has only
   * `name`, `agentRef`, `instructions` and `execution` (controller
   * `api/v1alpha1/agentworkflow_types.go`).
   */
  skillExclusions: boolean;

  /**
   * Durable stage approvals: a stage that waits for a decision shows as
   * Awaiting approval (status, plan runs filter), and Approve and Reject are
   * offered from the application Migration tab and the inventory at any
   * time, not only while someone watches the run.
   *
   * Off: no stage is Awaiting approval (the status is derived only while
   * this is on), and the Awaiting approval filter and the Migration tab's
   * Approve and Reject are hidden. An approval exists only as a pending
   * permission request in the live session (`liveApprovals`); a request
   * nobody answers is denied, not left waiting.
   *
   * Waits on: a gate after the stage in the AgentWorkflowRun controller
   * (`docs/agentic-handoff.md` section 6A). A stage with
   * `execution.mode: approve` runs its actions without asking; once its
   * AgentRun succeeds the workflow run waits (proposed
   * `status.stages[].awaitingDecision`) until a decision on that workflow
   * run (route `stageDecision`) starts the next stage or fails the run.
   * Today `approve` makes the harness ask before each action instead, and
   * an unanswered ask is denied after `HARNESS_HITL_TIMEOUT_SECONDS` or at
   * once when no viewer is attached (controller `harness/internal/tee/tee.go`).
   * `konveyor/agentic-controller` PR 348 (attended workflow) points at
   * attended-only.
   */
  stageApproval: boolean;

  /**
   * A run's pod logs (the Logs tab of the stage run page), both live from
   * the pod and after the run ends: the live view reads the same route.
   *
   * Off: the tab and every link to it are hidden ("View logs", "Review
   * stage" opens the stage on Details), and the stage page's approval alert
   * asks to check the commits only. The Hub serves no logs today, live or
   * saved.
   *
   * Waits on: run artifact persistence (`konveyor/agentic-controller` ADR
   * 0024, PR 353, issue 341) and a Hub route for it, expected at
   * `GET /hub/agentic/agentruns/:name/logs?container=&offset=`.
   */
  agentRunLogs: boolean;

  /**
   * A run's transcript after its pod is gone (Transcript on the stage run
   * page, the transcript of the test run page).
   *
   * Off: the tab and every link to it are hidden, and the test run page
   * ends with its facts.
   *
   * Waits on: the same ADR 0024 (`konveyor/agentic-controller` PR 353, issue
   * 341) and a Hub route, expected at `GET /hub/agentic/agentruns/:name/transcript?offset=`.
   */
  agentRunTranscript: boolean;

  /**
   * Descriptions of Agents, Models, Skill collections and Plans: the form
   * fields, the writes, and where they are shown.
   *
   * Off: description inputs are hidden and never sent, and descriptions
   * are not shown. Skill descriptions are supported
   * (`SkillCard.spec.description`), and display names live in the
   * create-time `konveyor.io/display-name` annotation, so neither is gated.
   * The same proposed fields carry renames (`spec.displayName`): off, an
   * Agent, Model or Skill collection keeps the name it was created with.
   *
   * Waits on: a `description` on `AgentSpec`, `GatewaySpec`,
   * `AgentWorkflowSpec` and `SkillCollectionSpec`, or an annotation the Hub
   * keeps on update (hub `internal/api/agentic.go`: every update copies
   * only `spec`).
   */
  entityDescriptions: boolean;

  /**
   * Agent capabilities: the Capabilities field of the agent form and the
   * capabilities shown on an Agent's details.
   *
   * Off: the field and the Capabilities fact are hidden, and nothing is
   * sent.
   *
   * Waits on: a `capabilities` field on `AgentSpec`, which has `image`,
   * `prompt`, `gateways`, `skillCards`, `skillCollections`, `params`,
   * `gitConfig` and `execution` only (controller
   * `api/v1alpha1/agent_types.go`); the adapter writes
   * `spec.capabilities` only while this is on (`agentic/adapters/agents.ts`).
   */
  agentCapabilities: boolean;

  /**
   * What a run produced: its commits and pushed branch on the Migration tab,
   * plan runs and stage runs.
   *
   * Off: the stage page has no Commits section and a plan run has no
   * Commits fact. The Migration tab shows commits only when a
   * run reports them, so it needs no switch.
   *
   * Waits on: the push record in the harness termination data
   * (`konveyor/agentic-controller` PR 349, issue 129).
   */
  runResults: boolean;

  /**
   * The skills a run actually assembled: the skills of a plan run and its
   * stages.
   *
   * Off: the Skills by stage section of a plan run and the Skills section
   * of a stage run are hidden.
   *
   * Waits on: the assembled skills on `AgentRun.status`
   * (`konveyor/agentic-controller` issue 172).
   */
  runSkills: boolean;
}

export type CapabilityKey = keyof ProposedCapabilities;

export interface Capabilities extends Readonly<ProposedCapabilities> {
  /**
   * Approve is answered through the live ACP session (the harness's
   * permission request, from the stage run page), the path the Hub supports
   * today. Derived: on exactly when `stageApproval` is off.
   */
  readonly liveApprovals: boolean;
}

/**
 * The development mock's `agentic-proposed` group serves every proposed
 * route and field (`MOCK=stub` turns it on), so mock mode and the e2e suite
 * run with every capability on. The mock starts only in a development
 * bundle (`index.tsx`), so a production bundle ignores `MOCK` here too.
 */
const servedByMock =
  process.env.NODE_ENV === "development" &&
  isMockStubEnabled(ENV.MOCK, "agentic-proposed");

/**
 * Read it where the feature renders or is called (in render, in a hook's
 * `enabled`, or as an argument to a REST function), not at module load, so
 * tests can switch a capability off with `withCapabilities()`. Route tables
 * are the exception: they are built at load.
 */
export const capabilities: Capabilities = {
  applicationMigrations: servedByMock,
  targetProfilePlans: servedByMock,
  providers: servedByMock,
  defaultModel: servedByMock,
  modelCredentials: servedByMock,
  hubScopeSkills: servedByMock,
  agentTestRunAddedSkills: servedByMock,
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
  get liveApprovals() {
    return !this.stageApproval;
  },
};
