/**
 * Execution side of the agentic mock server: plan runs and the per-application
 * migration view.
 *
 * One source of truth: the run records below. The plan-run list, run detail,
 * stage detail, an application's plan-runs tab and the inventory migration
 * status all read them, so one run shows one status everywhere.
 *
 * Mock worlds (`mock-world.ts`): the world's scenario and stage select a
 * seeded set of runs (see `seedWorld`). Changing either re-seeds the runs.
 * Within a world, user actions (start, approve, reject) mutate the records and
 * the server advances runs over time:
 *   - a started run is Pending for 2 s, then runs each stage for 4 s;
 *   - a stage that requires approval stops as AwaitingApproval when the
 *     execution policy is `interactive` (seeded "action required" runs always
 *     wait for a decision);
 *   - approving a stage completes it and starts the next one; approving the
 *     last stage completes the run.
 * Seeded runs are snapshots: they do not progress until a user acts on them.
 *
 * A plan run snapshots its Plan's stages when it starts, so editing or deleting
 * stages of the Plan never changes an existing run.
 *
 * A run is started one application at a time, as the UI posts one
 * AgentWorkflowRun per application (`startWorkflowRun`): the first workflow
 * run of a plan run creates it, the next ones add their application. A
 * record keeps the workflow run name of each application, so the Hub
 * routes (`crd/execution-codec.ts`) and the stage AgentRuns
 * (`observability.ts`) name them alike.
 *
 * The records keep each stage's agent messages (`MockStageRun`); the plan
 * runs this module serves (`listPlanRuns`, `getPlanRun`) do not carry them,
 * and a waiting stage says since when it waits (`awaitingSince`, its last
 * agent message). `listRunsWithMessages` and `getRunWithMessages` give the
 * records with their messages, for the transcript and the workflow runs.
 */
import {
  ApplicationMigrationStageExecution,
  ApplicationMigrationView,
  EntityId,
  HubRef,
  PlanRun,
  PlanRunTargetProfile,
  PlanStage,
  RunStatus,
  StageMessage,
  StageRun,
  isCommitOf,
} from "@app/agentic";
import { toResourceName } from "@app/agentic/adapters";
import type { MigrationPathResource } from "@app/api/agentic/proposed";
import { Application } from "@app/api/models";
import { mockApplicationArray } from "@mocks/stub-new-work/applications";
import { mockArchetypes } from "@mocks/stub-new-work/archetypes";

import {
  StoredPlan,
  badRequest,
  conflict,
  db,
  findApplication,
  findArchetype,
  findTargetProfile,
  notFound,
  resolveAgentRef,
  resolvePlanRef,
  resolveSkillRef,
} from "./db";
import {
  MockPlanRun,
  MockStageRun,
  PlanRunTemplate,
  mockMigrationPlans,
  mockPlanRuns,
} from "./fixtures";
import { MockScenario, getMockWorld } from "./mock-world";
import { selectPortfolio } from "./portfolio";
import {
  assignedPlanFor,
  defaultPathOf,
  excludedSkillIdsOf,
  migrationPathsOf,
  pathsUsingPlan,
  presentSkillsByStage,
  resolveSkillsByStage,
  resolvedSkillIds,
  stagesOfPlan,
  targetProfilePickOf,
} from "./skill-resolution";

// ---------------------------------------------------------------------------
// Timing
// ---------------------------------------------------------------------------

export const PENDING_MS = 2000;
export const STAGE_MS = 4000;

// ---------------------------------------------------------------------------
// Records
// ---------------------------------------------------------------------------

interface RunClock {
  /** Index into `run.stageRuns` (execution order). */
  index: number;
  phase: "pending" | "running";
  /** When the current phase started (ms). */
  since: number;
}

/** One application's AgentWorkflowRun of a plan run. */
interface WorkflowRunRecord {
  /** The workflow run's name: the posted one, or the seeded run's. */
  name: string;
  /** The target profile the application runs on (null: none). */
  targetProfileId: number | null;
  /** As posted: `spec.gateway` and `spec.params`. */
  gateway?: string;
  params?: Record<string, string>;
}

interface RunRecord {
  run: MockPlanRun;
  /** The run's number: "Run #N" and the seed of its commit hashes. */
  number: number;
  /** By application id, one per application of the run. */
  workflowRuns: Map<number, WorkflowRunRecord>;
  /** A started run's Plan when it started: its stages and exclusions. */
  snapshot?: Pick<StoredPlan, "stages" | "excludedSkills">;
  /** The run's own exclusions, on top of its Plan's (a started run's). */
  excludedSkillIds?: Set<EntityId>;
  /** Present while the server advances the run over time. */
  clock?: RunClock;
  /** A running stage whose agent messages are revealed over time. */
  live?: { index: number; since: number };
}

interface World {
  key: string;
  records: RunRecord[];
}

let world: World | undefined;

const worldKey = () => {
  const { scenario, stage } = getMockWorld();
  return `${scenario}:${stage}`;
};

/** Forget all runs; the next read seeds the runs of the current world. */
export const resetExecutionWorld = () => {
  world = undefined;
};

// ---------------------------------------------------------------------------
// Content generators
// ---------------------------------------------------------------------------

const MINUTE = 60000;

const runNumber = (id: EntityId) => {
  const value = Number(id);
  return Number.isFinite(value) ? value : 0;
};

/** Deterministic fake commit hash (e2e specs rely on run 1 stage 1 = 007a69cafe). */
export const mockRunHash = (runId: EntityId, stageIndex: number): string =>
  ((runNumber(runId) * 31337 + stageIndex * 104729) % 16777216)
    .toString(16)
    .padStart(6, "0") + "cafe";

/**
 * A stage's commits as each application's own: in a run on
 * several applications every application's agent run commits to its own
 * repository, so each commit of the stage becomes one commit per
 * application, with that application and its own hash (the first
 * application keeps the original, which e2e specs read). Commits that
 * already name an application are kept. Used wherever a stage gets
 * commits: seeding, and a stage finishing or stopping for approval as a
 * run advances (after an approval, in a run a user started). A run on one
 * application is unchanged.
 */
const stageCommitsPerApplication = (
  stageRun: MockStageRun,
  applications: PlanRun["applications"]
): MockStageRun => {
  const commits = stageRun.commits ?? [];
  if (
    applications.length < 2 ||
    commits.length === 0 ||
    commits.some((commit) => commit.application != null)
  ) {
    return stageRun;
  }
  const hashFor = (hash: string, applicationId: number, index: number) => {
    if (index === 0) return hash;
    const head = parseInt(hash.slice(0, 6), 16);
    return Number.isNaN(head)
      ? `${hash}${applicationId}`
      : ((head + applicationId * 65537) % 16777216)
          .toString(16)
          .padStart(6, "0") + hash.slice(6);
  };
  return {
    ...stageRun,
    commits: applications.flatMap((application, index) =>
      commits.map((commit) => ({
        ...commit,
        hash: hashFor(commit.hash, application.id, index),
        application: { id: application.id, name: application.name },
      }))
    ),
  };
};

/** Every stage of a run with its commits per application. */
const commitsPerApplication = (run: MockPlanRun): MockPlanRun => ({
  ...run,
  stageRuns: run.stageRuns.map((stageRun) =>
    stageCommitsPerApplication(stageRun, run.applications)
  ),
});

const PROGRESS_SCRIPT: Array<{ relativeMs: number; content: string }> = [
  { relativeMs: 0, content: "" },
  {
    relativeMs: 4000,
    content: "Connected to application repository. Cloning source files...",
  },
  {
    relativeMs: 10000,
    content:
      "Source scan complete. Analyzing dependencies and import statements.",
  },
  {
    relativeMs: 18000,
    content:
      "Identified migration-relevant patterns. Building transformation plan.",
  },
  {
    relativeMs: 26000,
    content:
      "Dependency graph resolved. Determining optimal transformation sequence.",
  },
  {
    relativeMs: 34000,
    content: "Generating application-specific migration instructions.",
  },
  {
    relativeMs: 42000,
    content: "Draft migration proposal ready. Preparing for review.",
  },
];

/** The progress messages a running stage has sent `elapsedMs` after it started. */
export const progressMessages = (
  stageName: string,
  elapsedMs: number,
  startedAt: number
): StageMessage[] =>
  PROGRESS_SCRIPT.filter((entry) => entry.relativeMs <= elapsedMs).map(
    (entry) => ({
      role: "agent" as const,
      content:
        entry.relativeMs === 0
          ? `Starting "${stageName}": initializing analysis environment.`
          : entry.content,
      timestamp: new Date(startedAt + entry.relativeMs).toISOString(),
    })
  );

const FAILURE_OUTPUT =
  "Error: Unable to resolve dependency tree. 14 conflicting packages require manual resolution before migration can proceed.";

/** Failure details per Plan, shown as evidence in the application view. */
const PLAN_FAILURE_DETAILS: Record<
  EntityId,
  { summary: string; evidence: string[] }
> = {
  "1": {
    summary: "Validation stopped after two integration tests failed.",
    evidence: [
      "InventoryRepositoryIT: expected 200, received 500",
      "StockReservationIT: database timeout after 30 seconds",
    ],
  },
  "2": {
    summary: "Validation stopped after a migrated test failed.",
    evidence: [
      "OrderResourceIT: response contract changed",
      "One consumer still expects the legacy error payload",
    ],
  },
  "3": {
    summary: "The security review found an unresolved runtime exception.",
    evidence: [
      "Container requests a fixed root UID",
      "The exception has no approved justification",
    ],
  },
  "4": {
    summary: "Deployment validation found an unavailable dependency.",
    evidence: [
      "spring-cloud-starter-sleuth is unsupported on Spring Boot 3",
      "OpenTelemetry replacement requires review",
    ],
  },
  "5": {
    summary: "The Java 17 build found an incompatible library.",
    evidence: [
      "legacy-xml-parser 2.4 uses removed JDK internals",
      "No compatible version is approved in the dependency catalog",
    ],
  },
  "6": {
    summary: "Validation found a Windows-only API dependency.",
    evidence: [
      "System.Drawing.Common is called by ReportRenderer",
      "A cross-platform rendering replacement is required",
    ],
  },
  "7": {
    summary: "The selected platform cannot satisfy a runtime constraint.",
    evidence: [
      "The application requires Windows authentication",
      "The target namespace does not provide a compatible identity integration",
    ],
  },
  "8": {
    summary: "The runtime upgrade found an incompatible native module.",
    evidence: [
      "canvas 2.x has no approved Node.js 22 build",
      "Image preview behavior requires regression testing",
    ],
  },
};

const snapshotStage = (stage: PlanStage) => ({
  stageId: stage.id,
  name: stage.name,
  agent: { ...stage.agent },
  instructions: stage.instructions,
  requiresApproval: stage.requiresApproval,
  order: stage.order,
});

const pendingStage = (stage: PlanStage): MockStageRun => ({
  ...snapshotStage(stage),
  status: "Pending",
});

const succeededStage = (
  runId: EntityId,
  stage: PlanStage,
  index: number,
  startMs: number,
  endMs: number
): MockStageRun => ({
  ...snapshotStage(stage),
  status: "Succeeded",
  startedAt: new Date(startMs).toISOString(),
  completedAt: new Date(endMs).toISOString(),
  messages: [
    {
      role: "agent",
      content: `Starting "${stage.name}": initializing execution environment.`,
      timestamp: new Date(
        startMs + Math.min(5000, (endMs - startMs) / 4)
      ).toISOString(),
    },
    {
      role: "agent",
      content: `"${stage.name}" completed successfully.`,
      timestamp: new Date(
        endMs - Math.min(15000, (endMs - startMs) / 4)
      ).toISOString(),
    },
  ],
  commits: [
    {
      hash: mockRunHash(runId, index),
      message: `${stage.name}: apply migration changes`,
      stageName: stage.name,
    },
  ],
});

const runningStage = (stage: PlanStage, startMs: number): MockStageRun => ({
  ...snapshotStage(stage),
  status: "Running",
  startedAt: new Date(startMs).toISOString(),
  messages: [],
  commits: [],
});

const awaitingStage = (
  runId: EntityId,
  stage: PlanStage,
  index: number,
  startMs: number,
  readyMs: number
): MockStageRun => ({
  ...snapshotStage(stage),
  status: "AwaitingApproval",
  startedAt: new Date(startMs).toISOString(),
  messages: [
    {
      role: "agent",
      content: `Starting "${stage.name}": analyzing application against migration criteria.`,
      timestamp: new Date(
        startMs + Math.min(5000, (readyMs - startMs) / 4)
      ).toISOString(),
    },
    {
      role: "agent",
      content:
        "Analysis complete. Migration proposal ready for architect review. Awaiting your approval to continue.",
      timestamp: new Date(readyMs).toISOString(),
    },
  ],
  commits: [
    {
      hash: mockRunHash(runId, index),
      message: `${stage.name}: proposal ready for review`,
      stageName: stage.name,
    },
  ],
});

const failedStage = (
  stage: PlanStage,
  startMs: number,
  endMs: number,
  output = FAILURE_OUTPUT
): MockStageRun => ({
  ...snapshotStage(stage),
  status: "Failed",
  startedAt: new Date(startMs).toISOString(),
  completedAt: new Date(endMs).toISOString(),
  output,
  messages: [
    {
      role: "agent",
      content: `Starting "${stage.name}": scanning source code and analyzing dependencies.`,
      timestamp: new Date(startMs + 10000).toISOString(),
    },
    {
      role: "agent",
      content: output,
      timestamp: new Date(endMs).toISOString(),
    },
  ],
  commits: [],
});

// ---------------------------------------------------------------------------
// Seeding
// ---------------------------------------------------------------------------

type SeedPhase =
  | "Pending"
  | "Running"
  | "AwaitingApproval"
  | "Failed"
  | "Succeeded";

/**
 * Membership of the seeded runs in the execution scenarios: every portfolio
 * app once, each on a plan that exactly one of its target profiles uses (its
 * snapshot resolves with that profile, `seedPicksFor`). Java EE and Legacy
 * Java applications have a second runnable path (Java lift and shift), so
 * "each on its default plan" does not apply to them: they have none.
 */
export const EXECUTION_MEMBERSHIP: Record<EntityId, number[]> = {
  "1": [1, 3, 8],
  "2": [4, 5, 12],
  "3": [2],
  "4": [7],
  "5": [15, 16],
  "6": [18],
  "7": [13, 14],
};

/** Runs waiting for a decision in the `actionRequired` scenario; the rest run. */
const ACTION_REQUIRED_RUN_IDS = new Set<EntityId>(["1", "2", "4", "7"]);

/**
 * Configured-world runs whose fixture phase is replaced, so that nothing is
 * running in the "Fully configured. Ready to trigger migrations." world.
 */
const CONFIGURED_OVERRIDES: Record<
  EntityId,
  { phase: SeedPhase; index: number }
> = {
  "4": { phase: "Failed", index: 0 },
  "6": { phase: "Succeeded", index: 0 },
};

const SEED_SCENARIOS_WITHOUT_RUNS: MockScenario[] = [
  "initial",
  "partialConfiguration",
];

const EXECUTION_SCENARIOS: MockScenario[] = [
  "queued",
  "running",
  "actionRequired",
  "failed",
  "completed",
];

/** Stage definitions a seeded run was started with (the fixture Plan). */
const seedStagesFor = (planId: EntityId): PlanStage[] =>
  mockMigrationPlans.find((plan) => plan.id === planId)?.stages ?? [];

/**
 * The skills snapshot of a seeded run: the resolver on the fixture Plan the
 * run was started with and the run's applications, each on its target
 * profile that uses the run's Plan (`seedPicksFor`), as `createRun` does.
 */
const seedSkillsFor = (
  planId: EntityId,
  applications: PlanRun["applications"]
): PlanRun["skills"] => {
  const plan = mockMigrationPlans.find((candidate) => candidate.id === planId);
  return resolveRunSkills(
    {
      stages: seedStagesFor(planId),
      excludedSkills: plan?.excludedSkills,
    },
    applications.map((application) => application.id),
    { targetProfileIds: seedPicksFor(planId, applications) }
  );
};

/**
 * The target profile each application of a seeded run ran on: its only path
 * whose profile uses the run's Plan, as a start without a pick
 * (`planPicksFor`); none when no path does. The fixtures never have several
 * (a test checks it); after a user assigned the Plan to a second profile of
 * the same archetypes, the seeded snapshot takes none instead of failing
 * every read.
 */
export const seedPicksFor = (
  planId: EntityId,
  applications: PlanRun["applications"]
): Map<number, number | null> =>
  new Map(
    applications.map((ref) => {
      const application = findApplication(ref.id);
      const using =
        application != null ? pathsUsingPlan(application, planId) : [];
      return [ref.id, using.length === 1 ? using[0].profile.id : null];
    })
  );

/**
 * The target profile each application of a run ran on, from the picks the
 * run was created with (null or no entry: none), with the profile's
 * archetype. Picks are validated before a run is created, so a profile
 * that is not found only happens after a Hub archetype write removed it.
 */
const runTargetProfiles = (
  applications: PlanRun["applications"],
  picks: ReadonlyMap<number, number | null>
): PlanRunTargetProfile[] =>
  applications.map((application) => {
    const profileId = picks.get(application.id) ?? null;
    const found = profileId != null ? findTargetProfile(profileId) : undefined;
    return {
      application: { id: application.id, name: application.name },
      targetProfile:
        found != null
          ? { id: found.profile.id, name: found.profile.name }
          : profileId != null
            ? { id: profileId, name: String(profileId) }
            : null,
      ...(found != null
        ? { archetype: { id: found.archetype.id, name: found.archetype.name } }
        : {}),
    };
  });

/** The target profiles of a seeded run: the picks its snapshot resolves with. */
const seedTargetProfilesFor = (
  planId: EntityId,
  applications: PlanRun["applications"]
) => runTargetProfiles(applications, seedPicksFor(planId, applications));

const applicationRefs = (ids: number[]) =>
  ids
    .map((id) => findApplication(id))
    .filter((application): application is Application => application != null)
    .map((application) => ({ id: application.id, name: application.name }));

/** Builds a run in a given phase at a given stage (0-based), timed from `baseMs`. */
const generateRun = (
  template: PlanRunTemplate,
  applications: PlanRun["applications"],
  phase: SeedPhase,
  stageIndex: number,
  baseMs: number,
  now: number
): RunRecord => {
  const stages = seedStagesFor(template.planId);
  const target = Math.min(
    Math.max(stageIndex, 0),
    Math.max(stages.length - 1, 0)
  );
  const stageStart = (i: number) => baseMs + i * 10 * MINUTE;
  const stageEnd = (i: number) => stageStart(i) + 9 * MINUTE;
  const base: MockPlanRun = {
    ...template,
    applications,
    skills: seedSkillsFor(template.planId, applications),
    targetProfiles: seedTargetProfilesFor(template.planId, applications),
    startedAt: new Date(baseMs).toISOString(),
    completedAt: undefined,
    status: phase,
    stageRuns: [],
  };
  let live: RunRecord["live"];
  switch (phase) {
    case "Pending":
      base.stageRuns = stages.map(pendingStage);
      break;
    case "Succeeded": {
      base.stageRuns = stages.map((stage, i) =>
        succeededStage(template.id, stage, i, stageStart(i), stageEnd(i))
      );
      base.completedAt = new Date(
        stages.length > 0 ? stageEnd(stages.length - 1) : baseMs
      ).toISOString();
      break;
    }
    case "Running": {
      const activeStart = Math.min(stageStart(target), now);
      base.stageRuns = stages.map((stage, i) =>
        i < target
          ? succeededStage(template.id, stage, i, stageStart(i), stageEnd(i))
          : i === target
            ? runningStage(stage, activeStart)
            : pendingStage(stage)
      );
      live = { index: target, since: now };
      break;
    }
    case "AwaitingApproval":
      base.stageRuns = stages.map((stage, i) =>
        i < target
          ? succeededStage(template.id, stage, i, stageStart(i), stageEnd(i))
          : i === target
            ? awaitingStage(template.id, stage, i, stageStart(i), stageEnd(i))
            : pendingStage(stage)
      );
      break;
    case "Failed":
      base.stageRuns = stages.map((stage, i) =>
        i < target
          ? succeededStage(template.id, stage, i, stageStart(i), stageEnd(i))
          : i === target
            ? failedStage(stage, stageStart(target), stageEnd(target))
            : pendingStage(stage)
      );
      base.completedAt = new Date(stageEnd(target)).toISOString();
      break;
  }
  return seededRecord(base, live);
};

/**
 * A seeded run's record: its number is its id, and each application's
 * workflow run is named after the run (`run-{id}`), the applications after
 * the first adding their id (`run-{id}-app-{application}`), as the stage
 * AgentRuns label them. Each runs on its target profile that uses the run's
 * Plan (`seedPicksFor`).
 */
const seededRecord = (
  run: MockPlanRun,
  live?: RunRecord["live"]
): RunRecord => {
  const picks = seedPicksFor(run.planId, run.applications);
  return {
    run,
    number: runNumber(run.id),
    workflowRuns: new Map(
      run.applications.map((application, index) => [
        application.id,
        {
          name: toResourceName(
            index > 0 ? `run-${run.id}-app-${application.id}` : `run-${run.id}`
          ),
          targetProfileId: picks.get(application.id) ?? null,
        },
      ])
    ),
    live,
  };
};

/** A fixture run as-is, with the stage snapshot attached to each stage run. */
const fixtureRun = (template: PlanRunTemplate): RunRecord => {
  const stages = seedStagesFor(template.planId);
  return seededRecord({
    ...template,
    applications: template.applications.map((ref) => ({ ...ref })),
    skills: seedSkillsFor(template.planId, template.applications),
    targetProfiles: seedTargetProfilesFor(
      template.planId,
      template.applications
    ),
    stageRuns: stages.map((stage) => {
      const content = template.stageRuns.find((sr) => sr.stageId === stage.id);
      return content
        ? { ...snapshotStage(stage), ...JSON.parse(JSON.stringify(content)) }
        : pendingStage(stage);
    }),
  });
};

const seedWorld = (
  scenario: MockScenario,
  stageNumber: number,
  now: number
): RunRecord[] => {
  if (SEED_SCENARIOS_WITHOUT_RUNS.includes(scenario)) return [];
  if (!EXECUTION_SCENARIOS.includes(scenario)) {
    // configured, preflightBlocked
    return mockPlanRuns.map((template) => {
      const override = CONFIGURED_OVERRIDES[template.id];
      return override
        ? generateRun(
            template,
            template.applications,
            override.phase,
            override.index,
            Date.parse(template.startedAt),
            now
          )
        : fixtureRun(template);
    });
  }
  const stageIndex = stageNumber - 1;
  return mockPlanRuns.map((template, runIndex) => {
    const applications = applicationRefs(
      EXECUTION_MEMBERSHIP[template.id] ?? []
    );
    const phase: SeedPhase =
      scenario === "queued"
        ? "Pending"
        : scenario === "running"
          ? "Running"
          : scenario === "failed"
            ? "Failed"
            : scenario === "completed"
              ? "Succeeded"
              : ACTION_REQUIRED_RUN_IDS.has(template.id)
                ? "AwaitingApproval"
                : "Running";
    const baseMs =
      now -
      (scenario === "completed" ? 3 : 1) * 60 * MINUTE -
      runIndex * 5 * MINUTE;
    return generateRun(template, applications, phase, stageIndex, baseMs, now);
  });
};

const ensureWorld = (): World => {
  const key = worldKey();
  if (!world || world.key !== key) {
    world = {
      key,
      records: seedWorld(
        getMockWorld().scenario,
        getMockWorld().stage,
        Date.now()
      ).map((record) => ({
        ...record,
        run: commitsPerApplication(record.run),
      })),
    };
  }
  return world;
};

// ---------------------------------------------------------------------------
// Progression
// ---------------------------------------------------------------------------

const isGate = (stage: MockStageRun) =>
  stage.requiresApproval &&
  stage.approvedAt == null &&
  db.executionPolicy.interactionMode === "interactive";

const startStage = (record: RunRecord, index: number, at: number) => {
  const stage = record.run.stageRuns[index];
  record.run.stageRuns[index] = {
    ...stage,
    status: "Running",
    startedAt: new Date(at).toISOString(),
    messages: [],
    commits: [],
  };
  record.run.status = "Running";
  record.clock = { index, phase: "running", since: at };
  record.live = { index, since: at };
};

const completeRun = (record: RunRecord, at: number) => {
  record.run.status = "Succeeded";
  record.run.completedAt = new Date(at).toISOString();
  record.clock = undefined;
  record.live = undefined;
};

/** Moves a timed run forward to `now` (tick on read). */
const advance = (record: RunRecord, now: number) => {
  while (record.clock) {
    const { clock } = record;
    if (clock.phase === "pending") {
      if (now - clock.since < PENDING_MS) return;
      if (record.run.stageRuns.length === 0) {
        completeRun(record, clock.since + PENDING_MS);
        return;
      }
      startStage(record, clock.index, clock.since + PENDING_MS);
      continue;
    }
    if (now - clock.since < STAGE_MS) return;
    const end = clock.since + STAGE_MS;
    const stage = record.run.stageRuns[clock.index];
    const definition = { ...stage, id: stage.stageId };
    if (isGate(stage)) {
      record.run.stageRuns[clock.index] = stageCommitsPerApplication(
        awaitingStage(
          String(record.number),
          definition,
          clock.index,
          clock.since,
          end
        ),
        record.run.applications
      );
      record.run.stageRuns[clock.index].approvedAt = undefined;
      record.run.status = "AwaitingApproval";
      record.clock = undefined;
      record.live = undefined;
      return;
    }
    record.run.stageRuns[clock.index] = {
      ...stageCommitsPerApplication(
        succeededStage(
          String(record.number),
          definition,
          clock.index,
          clock.since,
          end
        ),
        record.run.applications
      ),
      approvedAt: stage.approvedAt,
    };
    if (clock.index + 1 < record.run.stageRuns.length) {
      startStage(record, clock.index + 1, end);
    } else {
      completeRun(record, end);
    }
  }
};

const records = (): RunRecord[] => {
  const current = ensureWorld();
  const now = Date.now();
  current.records.forEach((record) => advance(record, now));
  return current.records;
};

// ---------------------------------------------------------------------------
// Presentation (names are resolved on read)
// ---------------------------------------------------------------------------

/** The run's skills snapshot with current names. */
const presentRunSkills = (
  run: MockPlanRun
): Pick<PlanRun, "skills" | "excludedSkills"> => ({
  ...(run.skills ? { skills: presentSkillsByStage(run.skills) } : {}),
  ...(run.excludedSkills
    ? {
        excludedSkills: run.excludedSkills
          .map(resolveSkillRef)
          .sort((a, b) => a.name.localeCompare(b.name)),
      }
    : {}),
});

/**
 * The run's target profiles with current names; a profile no longer found
 * keeps the names it had when the run was created.
 */
const presentTargetProfiles = (
  targetProfiles: PlanRunTargetProfile[]
): PlanRunTargetProfile[] =>
  targetProfiles.map((entry) => {
    const application = {
      id: entry.application.id,
      name:
        findApplication(entry.application.id)?.name ?? entry.application.name,
    };
    const found =
      entry.targetProfile != null
        ? findTargetProfile(entry.targetProfile.id)
        : undefined;
    return found != null
      ? {
          application,
          targetProfile: { id: found.profile.id, name: found.profile.name },
          archetype: { id: found.archetype.id, name: found.archetype.name },
        }
      : { ...entry, application };
  });

/** The run with current names and a live stage's messages so far. */
const presentRun = (record: RunRecord, now = Date.now()): MockPlanRun => {
  const { run, live } = record;
  const {
    skills: _skills,
    excludedSkills: _excludedSkills,
    targetProfiles,
    ...rest
  } = run;
  return {
    ...rest,
    planName: resolvePlanRef({ id: run.planId, name: run.planName }).name,
    applications: run.applications.map((ref) => ({
      id: ref.id,
      name: findApplication(ref.id)?.name ?? ref.name,
    })),
    ...(targetProfiles != null
      ? { targetProfiles: presentTargetProfiles(targetProfiles) }
      : {}),
    ...presentRunSkills(run),
    stageRuns: run.stageRuns.map((stageRun, index) => ({
      ...stageRun,
      agent: resolveAgentRef(stageRun.agent),
      messages:
        live?.index === index && stageRun.status === "Running"
          ? progressMessages(stageRun.name, now - live.since, live.since)
          : stageRun.messages,
    })),
  };
};

/** The latest agent message's time, of those at or before `limit` if given. */
export const lastAgentMessageAt = (stage: MockStageRun, limit?: string) =>
  stage.messages?.reduce<string | undefined>(
    (latest, message) =>
      message.role === "agent" &&
      (limit == null || message.timestamp <= limit) &&
      (latest == null || message.timestamp > latest)
        ? message.timestamp
        : latest,
    undefined
  );

/**
 * A run as it is served: its stages without their messages, a waiting
 * stage with since when it waits (its last agent message; none without
 * one).
 */
export const servedRun = (run: MockPlanRun): PlanRun => ({
  ...run,
  stageRuns: run.stageRuns.map((stage) => {
    const { messages: _messages, rejectedAt: _rejectedAt, ...stageRun } = stage;
    const since =
      stage.status === "AwaitingApproval"
        ? lastAgentMessageAt(stage)
        : undefined;
    return since != null ? { ...stageRun, awaitingSince: since } : stageRun;
  }),
});

// ---------------------------------------------------------------------------
// Plan run API
// ---------------------------------------------------------------------------

/** The runs with their stage messages, newest first. */
export const listRunsWithMessages = (planId?: EntityId | null): MockPlanRun[] =>
  records()
    .filter((record) => planId == null || record.run.planId === planId)
    .map((record) => presentRun(record));

export const listPlanRuns = (planId?: EntityId | null): PlanRun[] =>
  listRunsWithMessages(planId).map(servedRun);

const findRecord = (runId: EntityId) => {
  const record = records().find((candidate) => candidate.run.id === runId);
  if (!record) throw notFound(`Plan run "${runId}" not found.`);
  return record;
};

/** One run with its stage messages. */
export const getRunWithMessages = (runId: EntityId): MockPlanRun =>
  presentRun(findRecord(runId));

export const getPlanRun = (runId: EntityId): PlanRun =>
  servedRun(getRunWithMessages(runId));

/**
 * The AgentWorkflowRun name of one application of a run (`index`: its
 * place in the run): the posted one, else the seeded run's naming.
 */
export const workflowRunNameOf = (
  runId: EntityId,
  applicationId: number | undefined,
  index: number
): string => {
  const record = ensureWorld().records.find(
    (candidate) => candidate.run.id === runId
  );
  const name =
    applicationId != null
      ? record?.workflowRuns.get(applicationId)?.name
      : undefined;
  return (
    name ??
    toResourceName(
      index > 0 && applicationId != null
        ? `run-${runId}-app-${applicationId}`
        : `run-${runId}`
    )
  );
};

/** The plan run the AgentWorkflowRun `name` is part of, if any. */
export const runIdOfWorkflowRun = (name: string): EntityId | undefined =>
  records().find((record) =>
    [...record.workflowRuns.values()].some(
      (workflowRun) => workflowRun.name === name
    )
  )?.run.id;

/** What each application's workflow run of a run was posted with. */
export const workflowRunInputsOf = (
  runId: EntityId
): ReadonlyMap<number, Readonly<WorkflowRunRecord>> =>
  ensureWorld().records.find((candidate) => candidate.run.id === runId)
    ?.workflowRuns ?? new Map();

/**
 * When the given stage became the run's live stage (ms since the epoch),
 * the clock its progress messages are revealed by. Undefined unless the
 * stage is Running and live. For mocks that grow content over time the same
 * way (`observability.ts`). It writes no state of its own; like every read,
 * `records()` advances the runs first.
 */
export const getStageLiveSince = (
  runId: EntityId,
  stageId: EntityId
): number | undefined => {
  const record = records().find((candidate) => candidate.run.id === runId);
  const live = record?.live;
  if (record == null || live == null) return undefined;
  const stage = record.run.stageRuns[live.index];
  return stage?.stageId === stageId && stage.status === "Running"
    ? live.since
    : undefined;
};

export const runsUsingPlan = (planId: EntityId) =>
  records().filter((record) => record.run.planId === planId);

/** Approves the awaiting stage; the run continues with the next stage or completes. */
export const approveStage = (runId: EntityId, stageId: EntityId): PlanRun => {
  const record = findRecord(runId);
  const index = record.run.stageRuns.findIndex((sr) => sr.stageId === stageId);
  if (index === -1) {
    throw notFound(`Stage "${stageId}" not found in plan run "${runId}".`);
  }
  const stage = record.run.stageRuns[index];
  if (stage.status !== "AwaitingApproval") {
    throw conflict(`Stage "${stage.name}" is not awaiting approval.`);
  }
  const now = Date.now();
  record.run.stageRuns[index] = {
    ...stage,
    status: "Succeeded",
    approvedAt: new Date(now).toISOString(),
    completedAt: new Date(now).toISOString(),
  };
  if (index + 1 < record.run.stageRuns.length) {
    startStage(record, index + 1, now);
  } else {
    completeRun(record, now);
  }
  return servedRun(presentRun(record, now));
};

/** What a stage's agent run says when a reviewer rejected its proposal. */
export const REJECTED_OUTPUT =
  "The migration request was rejected during review.";

const rejectRun = (record: RunRecord) => {
  const index = record.run.stageRuns.findIndex(
    (sr) => sr.status === "AwaitingApproval"
  );
  const now = Date.now();
  if (index !== -1) {
    const stage = record.run.stageRuns[index];
    record.run.stageRuns[index] = {
      ...stage,
      status: "Failed",
      completedAt: new Date(now).toISOString(),
      rejectedAt: new Date(now).toISOString(),
      output: REJECTED_OUTPUT,
    };
  }
  record.run.status = "Failed";
  record.run.completedAt = new Date(now).toISOString();
  record.clock = undefined;
  record.live = undefined;
};

/**
 * A decision on stage `stageId` of run `runId`, as the workflow run that
 * waits posts it: approve continues the run (`approveStage`), reject fails
 * it. The same decision again (a retry) is accepted and changes nothing.
 * 409 when the stage never waited for one, or was decided the other way;
 * 404 for a stage the run does not have.
 */
export const decideStage = (
  runId: EntityId,
  stageId: EntityId,
  decision: "approve" | "reject"
): void => {
  const record = findRecord(runId);
  const stage = record.run.stageRuns.find((sr) => sr.stageId === stageId);
  if (stage == null) {
    throw notFound(`Stage "${stageId}" not found in plan run "${runId}".`);
  }
  if (stage.status === "AwaitingApproval") {
    if (decision === "approve") approveStage(runId, stageId);
    else rejectRun(record);
    return;
  }
  const taken =
    stage.approvedAt != null
      ? "approve"
      : stage.rejectedAt != null
        ? "reject"
        : undefined;
  if (taken === decision) return;
  throw conflict(
    taken == null
      ? `Stage "${stage.name}" is not awaiting approval.`
      : `Stage "${stage.name}" was already ${taken === "approve" ? "approved" : "rejected"}.`
  );
};

// ---------------------------------------------------------------------------
// Plan resolution
// ---------------------------------------------------------------------------

/** The applications the inventory shows (Hub applications in the portfolio). */
export const portfolioApplications = () =>
  selectPortfolio(mockApplicationArray);

/**
 * Every target profile of every archetype, by archetype then target profile
 * name, with the Plan it uses (none in `initial` for a seeded one, as the
 * workflows list hides it) and the archetype's portfolio applications: the
 * migration paths a run's applications can take (`migrationpaths`).
 */
export const listMigrationPaths = (): MigrationPathResource[] => {
  const applications = portfolioApplications();
  const byName = (a: { name: string }, b: { name: string }) =>
    a.name.localeCompare(b.name);
  return Object.values(mockArchetypes)
    .sort(byName)
    .flatMap((archetype) =>
      [...(archetype.profiles ?? [])].sort(byName).map((profile) => {
        const workflow = assignedPlanFor(profile.id)?.id;
        return {
          archetype: { id: archetype.id, name: archetype.name },
          targetProfile: { id: profile.id, name: profile.name },
          ...(workflow != null ? { workflow } : {}),
          applications: applications
            .filter((application) =>
              (application.archetypes ?? []).some(
                (ref) => ref.id === archetype.id
              )
            )
            .map(({ id, name }) => ({ id, name })),
        };
      })
    );
};

/**
 * Number of portfolio applications that the Plan can migrate: one of their
 * migration paths has a target profile that uses it (`pathsUsingPlan`),
 * whatever their default path or latest run. An application with paths on
 * two Plans counts for both. The inventory filtered by Plan matches the
 * same applications (any path's plan, `ApplicationMigrationView.
 * migrationPaths`), so the counts agree.
 */
export const planImpact = (planId: EntityId) => planApplications(planId).length;

/**
 * The applications counted by `planImpact`, as refs in name order: what the
 * plans list shows and what "Run migration plan" on a plan runs.
 */
export const planApplications = (planId: EntityId): HubRef[] =>
  portfolioApplications()
    .filter((application) => pathsUsingPlan(application, planId).length > 0)
    .map(({ id, name }) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name));

// ---------------------------------------------------------------------------
// Application migration view
// ---------------------------------------------------------------------------

const latestRecordFor = (applicationId: number) =>
  records()
    .filter((record) =>
      record.run.applications.some((ref) => ref.id === applicationId)
    )
    .sort(
      (a, b) =>
        Date.parse(b.run.startedAt) - Date.parse(a.run.startedAt) ||
        b.number - a.number
    )[0];

const scenarioPreflight = (
  application: Application
): Pick<ApplicationMigrationView, "preflight" | "preflightReason"> => {
  const { scenario } = getMockWorld();
  if (scenario === "partialConfiguration") {
    return application.id % 2 === 0
      ? {
          preflight: "blocked",
          preflightReason: "A verified model is unavailable.",
        }
      : {
          preflight: "reviewRequired",
          preflightReason: "A required application parameter needs review.",
        };
  }
  if (scenario === "preflightBlocked") {
    const outcome = application.id % 3;
    if (outcome === 1) {
      return {
        preflight: "blocked",
        preflightReason: "A source control credential reference is missing.",
      };
    }
    if (outcome === 2) {
      return {
        preflight: "reviewRequired",
        preflightReason: "The resolved migration target must be confirmed.",
      };
    }
  }
  return { preflight: "ready" };
};

const stageExecution = (
  run: PlanRun,
  stageRun: StageRun
): ApplicationMigrationStageExecution => ({
  stageName: stageRun.name,
  phase: stageRun.status,
  summary:
    stageRun.status === "Failed"
      ? (stageRun.output ?? PLAN_FAILURE_DETAILS[run.planId]?.summary)
      : undefined,
  evidence:
    stageRun.status === "Failed"
      ? PLAN_FAILURE_DETAILS[run.planId]?.evidence
      : undefined,
  completedAt: stageRun.completedAt,
});

/** A run's own choices: target profile picks and exclusions. */
export interface RunChoices {
  /**
   * By application id (null: none). Runs pass one for every application;
   * the application view passes none, so its default path's profile applies.
   */
  targetProfileIds?: ReadonlyMap<number, number | null>;
  /** Added to the plan's exclusions, for every origin. */
  excludedSkillIds?: ReadonlySet<EntityId>;
}

/** What each stage of `plan` gets for these applications (the resolver). */
export const resolveRunSkills = (
  plan: Pick<StoredPlan, "stages" | "excludedSkills">,
  applicationIds: number[],
  { targetProfileIds, excludedSkillIds }: RunChoices = {}
) =>
  resolveSkillsByStage({
    stages: stagesOfPlan(plan),
    context: { kind: "applications", applicationIds, targetProfileIds },
    excludedSkillIds: excludedSkillIdsOf(plan),
    runExcludedSkillIds: excludedSkillIds,
  });

/**
 * The application's skills for `plan`: `skills` per stage plus its own
 * every-stage group.
 */
const applicationSkillsFor = (
  plan: StoredPlan | undefined,
  applicationId: number
): Pick<ApplicationMigrationView, "skills"> => ({
  skills: resolveRunSkills(plan ?? { stages: [] }, [applicationId]),
});

/**
 * The application's migration paths (every target profile of its archetypes,
 * with the Plan it uses: the choices a run has) and its default path
 * (`defaultPathOf`): the target profile, archetype and Plan a run without a
 * pick uses, absent when no path, or several, have a Plan.
 */
const migrationChain = (
  application: Application
): Pick<
  ApplicationMigrationView,
  "targetProfile" | "archetype" | "plan" | "migrationPaths"
> => {
  const defaultPath = defaultPathOf(application);
  const archetype =
    defaultPath != null ? findArchetype(defaultPath.archetypeId) : undefined;
  return {
    migrationPaths: migrationPathsOf(application).flatMap(
      ({ archetypeId, profile, plan }) => {
        const owner = findArchetype(archetypeId);
        if (owner == null) return [];
        return [
          {
            archetype: { id: owner.id, name: owner.name },
            targetProfile: { id: profile.id, name: profile.name },
            ...(plan != null ? { plan: { id: plan.id, name: plan.name } } : {}),
          },
        ];
      }
    ),
    ...(defaultPath?.plan != null && archetype != null
      ? {
          targetProfile: {
            id: defaultPath.profile.id,
            name: defaultPath.profile.name,
          },
          archetype: { id: archetype.id, name: archetype.name },
          plan: { id: defaultPath.plan.id, name: defaultPath.plan.name },
        }
      : {}),
  };
};

/**
 * The migration view of an application. `configured`: at least one of its
 * paths has a Plan. `plan` is the default path's Plan, the one its next run
 * uses without a pick, never the plan of its latest run; that one is
 * `planRunPlan`, beside `planRun`. The skills are the default Plan's for
 * this application (only the context skills without a default).
 */
export const getApplicationMigration = (
  application: Application
): ApplicationMigrationView => {
  const record = latestRecordFor(application.id);
  const configured = migrationPathsOf(application).some(
    (path) => path.plan != null
  );
  const resolved = defaultPathOf(application)?.plan;
  if (!record) {
    if (!configured) {
      return {
        configured: false,
        ...migrationChain(application),
        intervention: "none",
        skills: applicationSkillsFor(undefined, application.id).skills,
        stages: [],
        preflightReason:
          "No target profile of this application's archetypes has a migration plan.",
      };
    }
    return {
      configured: true,
      ...migrationChain(application),
      ...scenarioPreflight(application),
      intervention: "none",
      ...applicationSkillsFor(resolved, application.id),
      stages: [],
      updatedAt: "2026-09-01T08:30:00Z",
    };
  }

  const run = presentRun(record);
  const awaiting = run.stageRuns.find((sr) => sr.status === "AwaitingApproval");
  const active =
    awaiting ??
    run.stageRuns.find(
      (sr) => sr.status === "Running" || sr.status === "Failed"
    ) ??
    (run.status === "Succeeded"
      ? run.stageRuns[run.stageRuns.length - 1]
      : undefined);
  const isActive = run.status !== "Succeeded" && run.status !== "Failed";
  const repositoryUrl = application.repository?.url;
  return {
    // Configured means a path has a plan for the next run, run or not.
    configured,
    ...migrationChain(application),
    planRun: { id: run.id, name: run.name },
    planRunPlan: { id: run.planId, name: run.planName },
    ...(isActive
      ? {
          preflight: "blocked" as const,
          preflightReason: `${run.name} is already in progress for this application.`,
        }
      : run.status === "Succeeded"
        ? {
            preflight: "blocked" as const,
            preflightReason: `${run.name} already migrated this application.`,
          }
        : scenarioPreflight(application)),
    runPhase: run.status === "AwaitingApproval" ? "Running" : run.status,
    currentStage: active?.name,
    intervention: awaiting ? "actionRequired" : "none",
    action: awaiting
      ? {
          title: `${awaiting.name} review required`,
          description: `The ${awaiting.name} Stage produced a migration proposal that requires a decision before the run continues.`,
          risk: application.id % 2 === 0 ? "medium" : "low",
          requestedAction: "Review Migration Proposal",
        }
      : undefined,
    ...applicationSkillsFor(resolved, application.id),
    result:
      run.status === "Succeeded"
        ? {
            repositoryName: application.name,
            targetBranch: run.targetBranch,
            branchUrl: repositoryUrl
              ? `${repositoryUrl}/tree/${encodeURIComponent(run.targetBranch)}`
              : undefined,
            commits: run.stageRuns.flatMap((sr) =>
              (sr.commits ?? [])
                .filter((commit) => isCommitOf(commit, application.id))
                .map((commit) => ({
                  ...commit,
                  url: repositoryUrl
                    ? `${repositoryUrl}/commit/${commit.hash}`
                    : commit.url,
                }))
            ),
          }
        : undefined,
    stages: run.stageRuns.map((sr) => stageExecution(run, sr)),
    startedAt: run.startedAt,
    updatedAt: run.completedAt ?? run.startedAt,
  };
};

/** The application's latest plan run: the one its migration view reads. */
export const latestRunFor = (
  applicationId: number
): MockPlanRun | undefined => {
  const record = latestRecordFor(applicationId);
  return record != null ? presentRun(record) : undefined;
};

export const getApplicationMigrations = (applicationIds: number[]) => {
  const requested = new Set(applicationIds);
  return Object.fromEntries(
    portfolioApplications()
      .filter((application) => requested.has(application.id))
      .map((application) => [
        application.id,
        getApplicationMigration(application),
      ])
  );
};

// ---------------------------------------------------------------------------
// Start and removal: one AgentWorkflowRun per application
// ---------------------------------------------------------------------------

const nextRunNumber = () =>
  records().reduce((max, record) => Math.max(max, record.number), 0) + 1;

/** What one application's AgentWorkflowRun of a plan run starts with. */
export interface WorkflowRunStartInput {
  /** The plan run (the batch label): its first workflow run creates it. */
  planRunId: EntityId;
  /** The workflow run's name, as posted. */
  name: string;
  planId: EntityId;
  applicationId: number;
  targetBranch: string;
  gateway?: string;
  params?: Record<string, string>;
  /**
   * The target profile pick: null for none; undefined when the run sent
   * none, then the application's only path whose profile uses the Plan
   * (none when no path, or several, do).
   */
  targetProfileId?: number | null;
  /** Skills the run excludes on top of its Plan's, for every origin. */
  excludedSkillIds?: readonly EntityId[];
}

/**
 * The run's snapshot for its applications so far: the skills each stage
 * gets (resolved with each application's target profile and the run's own
 * exclusions), the exclusions its snapshot lists, in name order, and the
 * target profile of each application.
 */
const snapshotChoices = (record: RunRecord) => {
  const plan = record.snapshot ?? { stages: [] };
  const targetProfileIds = new Map(
    [...record.workflowRuns].map(([applicationId, workflowRun]) => [
      applicationId,
      workflowRun.targetProfileId,
    ])
  );
  const skills = resolveRunSkills(
    plan,
    record.run.applications.map((application) => application.id),
    { targetProfileIds, excludedSkillIds: record.excludedSkillIds }
  );
  const listed = resolvedSkillIds(skills);
  const excludedSkills = [...(record.excludedSkillIds ?? [])]
    .filter((skillId) => listed.has(skillId))
    .flatMap((skillId) => {
      const skill = db.skills.find((candidate) => candidate.id === skillId);
      return skill != null ? [{ id: skill.id, name: skill.name }] : [];
    })
    .sort((a, b) => a.name.localeCompare(b.name));
  record.run.skills = skills;
  if (excludedSkills.length > 0) record.run.excludedSkills = excludedSkills;
  else delete record.run.excludedSkills;
  record.run.targetProfiles = runTargetProfiles(
    record.run.applications,
    targetProfileIds
  );
};

/**
 * Starts one application's workflow run of plan run `planRunId`. The first
 * creates the run, Pending, then advancing over time, named
 * `Run #{n}: {plan}` and numbered after the runs there are; the next ones
 * add their application to it. The run snapshots its Plan's stages when it
 * is created and its skills for every application it has. Refused: an
 * unknown Plan (404, as a missing workflow), an application outside the
 * portfolio, a target profile that is not one of the application's, a
 * second workflow run of one application in a run, or one on another Plan
 * than its run's (400). Nothing checks the application's preflight: the
 * UI does, as against the Hub.
 */
export const startWorkflowRun = (input: WorkflowRunStartInput): void => {
  const plan = db.plans.find((candidate) => candidate.id === input.planId);
  if (plan == null) {
    throw notFound(`agentworkflows.konveyor.io "${input.planId}" not found`);
  }
  const application = portfolioApplications().find(
    (candidate) => candidate.id === input.applicationId
  );
  if (application == null) {
    throw badRequest(`Application "${input.applicationId}" does not exist.`);
  }
  const using = pathsUsingPlan(application, plan.id);
  const targetProfileId =
    input.targetProfileId !== undefined
      ? (targetProfilePickOf(
          input.targetProfileId === null ? null : { id: input.targetProfileId },
          application,
          "spec.targetProfile"
        ) ?? null)
      : using.length === 1
        ? using[0].profile.id
        : null;
  const now = Date.now();
  let record = records().find(
    (candidate) => candidate.run.id === input.planRunId
  );
  if (record == null) {
    const number = nextRunNumber();
    record = {
      run: {
        id: input.planRunId,
        name: `Run #${number}: ${plan.name}`,
        planId: plan.id,
        planName: plan.name,
        applications: [],
        status: "Pending",
        targetBranch: input.targetBranch,
        startedAt: new Date(now).toISOString(),
        stageRuns: [...plan.stages]
          .sort((a, b) => a.order - b.order)
          .map((stage) =>
            pendingStage({ ...stage, agent: resolveAgentRef(stage.agent) })
          ),
      },
      number,
      workflowRuns: new Map(),
      snapshot: JSON.parse(
        JSON.stringify({
          stages: plan.stages,
          excludedSkills: plan.excludedSkills,
        })
      ),
      clock: { index: 0, phase: "pending", since: now },
    };
    ensureWorld().records.unshift(record);
  } else if (record.run.planId !== plan.id) {
    throw badRequest(
      `Plan run "${input.planRunId}" runs workflow "${record.run.planId}", not "${plan.id}".`
    );
  } else if (record.workflowRuns.has(application.id)) {
    throw badRequest(
      `${application.name} already has a workflow run in plan run "${input.planRunId}".`
    );
  }
  record.run.applications.push({
    id: application.id,
    name: application.name,
  });
  record.workflowRuns.set(application.id, {
    name: input.name,
    targetProfileId,
    ...(input.gateway ? { gateway: input.gateway } : {}),
    ...(input.params != null && Object.keys(input.params).length > 0
      ? { params: { ...input.params } }
      : {}),
  });
  if (input.excludedSkillIds != null && input.excludedSkillIds.length > 0) {
    record.excludedSkillIds = new Set([
      ...(record.excludedSkillIds ?? []),
      ...input.excludedSkillIds,
    ]);
  }
  snapshotChoices(record);
};

/**
 * Deletes the workflow run `name`: its application leaves its run (its
 * target profile, every-stage skills and commits with it); a run without
 * applications is gone. Nothing happens for an unknown name.
 */
export const removeWorkflowRun = (name: string): void => {
  const current = ensureWorld();
  for (const record of current.records) {
    const entry = [...record.workflowRuns].find(
      ([, workflowRun]) => workflowRun.name === name
    );
    if (entry == null) continue;
    const [applicationId] = entry;
    record.workflowRuns.delete(applicationId);
    const { run } = record;
    run.applications = run.applications.filter(
      (application) => application.id !== applicationId
    );
    if (run.applications.length === 0) {
      current.records = current.records.filter(
        (candidate) => candidate !== record
      );
      return;
    }
    run.targetProfiles = run.targetProfiles?.filter(
      (entry) => entry.application.id !== applicationId
    );
    if (run.skills != null) {
      run.skills = {
        ...run.skills,
        everyStage: run.skills.everyStage.filter(
          (group) => group.application?.id !== applicationId
        ),
      };
    }
    run.stageRuns = run.stageRuns.map((stage) =>
      stage.commits != null
        ? {
            ...stage,
            commits: stage.commits.filter(
              (commit) => commit.application?.id !== applicationId
            ),
          }
        : stage
    );
    return;
  }
};

/** Test helper: the phase of every run in the current world. */
export const runPhases = (): Record<EntityId, RunStatus> =>
  Object.fromEntries(
    records().map((record) => [record.run.id, record.run.status])
  );
