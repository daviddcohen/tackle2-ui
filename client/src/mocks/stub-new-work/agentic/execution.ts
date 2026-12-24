/**
 * Execution side of the agentic mock server: plan runs and the per-application
 * migration view.
 *
 * One source of truth: the records below, one per AgentWorkflowRun (plan
 * run), as the controller keeps them. The plan-run list, run detail, stage
 * detail, an application's plan-runs tab and the inventory migration status
 * all read them, so one run shows one status everywhere.
 *
 * Mock worlds (`mock-world.ts`): the world's scenario and stage select a
 * seeded set of runs (see `seedWorld`). Changing either re-seeds the runs.
 * Within a world, user actions (start, approve, reject, delete) mutate the
 * records and the server advances each run over time, on its own clock, as
 * the controller does:
 *   - a started run is Pending for 2 s (plus a stagger of up to 1.6 s by
 *     its place among the runs of its start), then runs each stage for 4 s;
 *   - a stage in approve mode (`requiresApproval`) stops as AwaitingApproval
 *     when the execution policy is `interactive`; no other stage waits;
 *   - approving a stage completes it and starts the run's next one (or ends
 *     the run after the last); rejecting fails the run. A decision on a stage
 *     that does not wait is a 409, the same decision again changes nothing;
 *   - a stage that fails ends its run (`Failed`, with the controller's
 *     `StageFailed` message as its `failureReason`).
 * Seeded runs are snapshots: they do not progress until a user acts on them.
 *
 * A run snapshots its Plan's stages when it starts, so editing or deleting
 * stages of the Plan never changes an existing run. A seeded run that waits
 * on a stage took that stage in approve mode.
 *
 * The seeds describe starts (`PlanRunTemplate`): one run per application of
 * a start, all labelled with the start's value (`startLabel`), named
 * `<plan prefix><5 characters>` as the Hub names a run from its
 * `generateName`. A started run keeps the name the Hub routes gave it
 * (`crd/execution-codec.ts`); the stage AgentRuns (`observability.ts`) are
 * named after it.
 *
 * The records keep each stage's agent messages (`MockStageRun`); the plan
 * runs it serves (`servedRun`) do not carry them, and a waiting stage says
 * since when it waits (`awaitingSince`, its last agent message, else its
 * start), also once decided. `listRunsWithMessages` and
 * `getRunWithMessages` give the runs with their messages, for the
 * transcript and the workflow runs.
 */
import {
  ApplicationMigrationStageExecution,
  ApplicationMigrationView,
  EntityId,
  EntityRef,
  HubRef,
  PlanRun,
  PlanStage,
  RunStatus,
  SkillsByStage,
  StageMessage,
  isTerminalRunPhase,
} from "@app/agentic";
import { latestRun, planRunNamePrefix } from "@app/agentic/adapters";
import {
  ApplicationRunBlocker,
  applicationRunBlocker,
} from "@app/agentic/run-eligibility";
import { stageFailedMessage } from "@app/agentic/run-outcome";
import type { MigrationPathResource } from "@app/api/agentic/proposed";
import { Application } from "@app/api/models";
import { mockApplicationArray } from "@mocks/stub-new-work/applications";
import { mockArchetypes } from "@mocks/stub-new-work/archetypes";
import { mockIdentities } from "@mocks/stub-new-work/dev-support";

import { GENERATED_NAME_ALPHABET } from "./crd/generated-names";
import {
  StoredPlan,
  badRequest,
  conflict,
  db,
  findApplication,
  findArchetype,
  findTargetProfile,
  isSeeded,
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
import { installScaleWideWorld } from "./scale-wide-world";
import {
  type ApplicationState,
  SCALE_CANCELED_STAGE,
  SCALE_FRESH_STAGE,
  installScaleWorld,
  scaleRunSeeds,
} from "./scale-world";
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
/**
 * The runs of one start do not start in the same millisecond: each waits
 * this much longer per place among them (cycling after five), so their
 * stages end apart.
 */
export const STAGGER_MS = 400;

const staggerOf = (position: number) => (position % 5) * STAGGER_MS;

// ---------------------------------------------------------------------------
// Records
// ---------------------------------------------------------------------------

interface RunClock {
  /** Index into the run's `stageRuns` (execution order). */
  index: number;
  phase: "pending" | "running";
  /** When the current phase started (ms). */
  since: number;
}

/** One AgentWorkflowRun: one plan run. */
interface RunRecord {
  /** Its name: the one the Hub routes gave it, or the seeded run's. */
  name: string;
  planId: EntityId;
  planName: string;
  /** Its application; none for a run posted without one (the Hub takes it). */
  application?: HubRef;
  /** Its start's label value (`START_LABEL`), when it has one. */
  startLabel?: string;
  /** Every label it was posted with (the Hub keeps them all). */
  labels?: Record<string, string>;
  /** Its `TARGET_BRANCH`. */
  targetBranch: string;
  /** When it was created, in whole seconds (`hubTimestamp`). */
  createdAt: string;
  /** The seed of its commit hashes. */
  hashSeed: number;
  /** Its place among the runs of its start (its commits and context vary by it). */
  position: number;
  /**
   * The target profile its start sent (`spec.targetProfile`), which its
   * skills snapshot resolves with: undefined when none was sent, null when
   * "none" was sent.
   */
  targetProfileId?: number | null;
  /** The archetype its start sent with the target profile (`spec.archetype`). */
  archetypeId?: number;
  /** As posted: `spec.gateway` and `spec.params`. */
  gateway?: string;
  params?: Record<string, string>;
  status: RunStatus;
  /** When it left Pending: a run that waits has none. */
  startedAt?: string;
  completedAt?: string;
  /** Its Ready condition's message once it failed. */
  failureReason?: string;
  /** Its own stages, from its own snapshot of the Plan. */
  stageRuns: MockStageRun[];
  /** Present while the server advances the run over time. */
  clock?: RunClock;
  /** A running stage whose agent messages are revealed over time. */
  live?: { index: number; since: number };
  /** A started run's Plan when it started: its stages and exclusions. */
  snapshot?: Pick<StoredPlan, "stages" | "excludedSkills">;
  /** The run's own exclusions, on top of its Plan's (a started run's). */
  excludedSkillIds?: Set<EntityId>;
  /** The run's own exclusions its snapshot lists, in name order. */
  excludedSkills?: EntityRef[];
  /** Its skills snapshot, with one every-stage group for its application. */
  skills?: SkillsByStage;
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

/** Deterministic fake commit hash. */
export const mockRunHash = (runId: EntityId, stageIndex: number): string =>
  ((runNumber(runId) * 31337 + stageIndex * 104729) % 16777216)
    .toString(16)
    .padStart(6, "0") + "cafe";

/**
 * One application's own commit hash for a stage commit. The first application
 * of a start keeps the hash; the others vary it by their id, so each has its
 * own commits.
 */
const ownHash = (hash: string, applicationId: number, position: number) => {
  if (position === 0) return hash;
  const head = parseInt(hash.slice(0, 6), 16);
  return Number.isNaN(head)
    ? `${hash}${applicationId}`
    : ((head + applicationId * 65537) % 16777216)
        .toString(16)
        .padStart(6, "0") + hash.slice(6);
};

/** A stage with its commits as one application's own (`ownHash`). */
const ownCommits = (
  stage: MockStageRun,
  applicationId: number,
  position: number
): MockStageRun =>
  position === 0 || stage.commits == null
    ? stage
    : {
        ...stage,
        commits: stage.commits.map((commit) => ({
          ...commit,
          hash: ownHash(commit.hash, applicationId, position),
          ...(commit.url != null
            ? {
                url: commit.url.replace(
                  commit.hash,
                  ownHash(commit.hash, applicationId, position)
                ),
              }
            : {}),
        })),
      };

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
  "java-ee-to-quarkus": {
    summary: "Validation stopped after two integration tests failed.",
    evidence: [
      "InventoryRepositoryIT: expected 200, received 500",
      "StockReservationIT: database timeout after 30 seconds",
    ],
  },
  "spring-boot-to-quarkus": {
    summary: "Validation stopped after a migrated test failed.",
    evidence: [
      "OrderResourceIT: response contract changed",
      "One consumer still expects the legacy error payload",
    ],
  },
  "java-lift-and-shift": {
    summary: "The security review found an unresolved runtime exception.",
    evidence: [
      "Container requests a fixed root UID",
      "The exception has no approved justification",
    ],
  },
  "spring-boot-3-modernization": {
    summary: "Deployment validation found an unavailable dependency.",
    evidence: [
      "spring-cloud-starter-sleuth is unsupported on Spring Boot 3",
      "OpenTelemetry replacement requires review",
    ],
  },
  "legacy-java-runtime-modernization": {
    summary: "The Java 17 build found an incompatible library.",
    evidence: [
      "legacy-xml-parser 2.4 uses removed JDK internals",
      "No compatible version is approved in the dependency catalog",
    ],
  },
  "net-framework-to-net-8": {
    summary: "Validation found a Windows-only API dependency.",
    evidence: [
      "System.Drawing.Common is called by ReportRenderer",
      "A cross-platform rendering replacement is required",
    ],
  },
  "net-lift-and-shift": {
    summary: "The selected platform cannot satisfy a runtime constraint.",
    evidence: [
      "The application requires Windows authentication",
      "The target namespace does not provide a compatible identity integration",
    ],
  },
  "node-js-runtime-modernization": {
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

/**
 * A stage that waits for a decision. Only a stage in approve mode waits, so
 * the stage is in approve mode in the snapshot of the run that waits on it.
 */
const awaitingStage = (
  runId: EntityId,
  stage: PlanStage,
  index: number,
  startMs: number,
  readyMs: number
): MockStageRun => ({
  ...snapshotStage(stage),
  requiresApproval: true,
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

/**
 * Why a workflow run failed on a stage that did not succeed: the
 * controller's Ready condition message (`StageFailed`), with the stage's
 * name in the workflow (its id) and its AgentRun's reason.
 */
export const stageFailureReason = (stage: MockStageRun) =>
  stageFailedMessage(stage.stageId, stage.output ?? "Failed");

// ---------------------------------------------------------------------------
// Seeding
// ---------------------------------------------------------------------------

type SeedPhase =
  | "Pending"
  | "Running"
  | "AwaitingApproval"
  | "Failed"
  | "Succeeded"
  | "Canceled";

/**
 * The applications of each seeded start in the execution scenarios: every
 * portfolio application once, on a plan that one of its target profiles uses
 * (`seedPicksFor`). Settlement Desktop API (16) has no archetype, so no target
 * profile. Start 8 (canceled) is only in the configured world.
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
 * Runs whose fixture phase is replaced, so that nothing is running in the
 * `configured` world.
 */
const CONFIGURED_OVERRIDES: Record<EntityId, ApplicationState> = {
  "4": { phase: "Failed", stage: 0 },
  "6": { phase: "Succeeded", stage: 0 },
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
 * The target profile the seeded start sent for each application: its first
 * path (in migration path order) whose profile uses the run's Plan; none
 * when no path does. The fixtures never have several; the scale world does
 * (several Java lift and shift profiles), and its seeded starts sent the first.
 */
export const seedPicksFor = (
  planId: EntityId,
  applications: HubRef[]
): Map<number, number | null> =>
  new Map(
    applications.map((ref) => {
      const application = findApplication(ref.id);
      const using =
        application != null ? pathsUsingPlan(application, planId) : [];
      return [ref.id, using[0]?.profile.id ?? null];
    })
  );

const applicationRefs = (ids: number[]) =>
  ids
    .map((id) => findApplication(id))
    .filter((application): application is Application => application != null)
    .map((application) => ({ id: application.id, name: application.name }));

/** A deterministic 5 characters of the API server's alphabet for `key`. */
const seededSuffix = (key: string) => {
  // FNV-1a: the same key gives the same characters on every seed.
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++) {
    hash = Math.imul(hash ^ key.charCodeAt(i), 16777619) >>> 0;
  }
  let suffix = "";
  for (let i = 0; i < 5; i++) {
    suffix += GENERATED_NAME_ALPHABET[hash % GENERATED_NAME_ALPHABET.length];
    hash = Math.floor(hash / GENERATED_NAME_ALPHABET.length);
  }
  return suffix;
};

/**
 * A seeded run's name, as the Hub names a run created with the plan's
 * `generateName` (`planRunNamePrefix`): the prefix and 5 characters, here
 * the same on every seed (from the start and the application), another
 * when `taken` has it.
 */
const seededRunName = (
  template: Pick<PlanRunTemplate, "id" | "planId">,
  applicationId: number,
  taken: ReadonlySet<string>
) => {
  const prefix = planRunNamePrefix(template.planId);
  for (let attempt = 0; ; attempt++) {
    const name = `${prefix}${seededSuffix(
      `${template.id}:${applicationId}:${attempt}`
    )}`;
    if (!taken.has(name)) return name;
  }
};

/**
 * Time `ms` as the Hub serves a resource's times (`metav1.Time`): RFC 3339
 * in whole seconds, the milliseconds dropped.
 */
export const hubTimestamp = (ms: number) =>
  new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");

/**
 * A seeded start's label value, as `newStartId` makes one: its creation
 * time (UTC) and 4 characters from its id.
 */
const seededStartLabel = (templateId: EntityId, createdAt: string) => {
  const iso = new Date(createdAt).toISOString();
  const date = iso.slice(0, 10).replace(/-/g, "");
  const time = iso.slice(11, 19).replace(/:/g, "");
  const suffix = seededSuffix(`start:${templateId}`).slice(0, 4);
  return `${date}-${time}-${suffix}`;
};

/** What one seeded run holds: its stages and how it stands. */
type SeedRun = Pick<
  RunRecord,
  "status" | "stageRuns" | "completedAt" | "failureReason" | "live"
>;

/**
 * One application's run in a given state: its stages up to `state.stage`
 * (0-based) succeeded, that stage in `state.phase`, the rest Pending (a
 * Succeeded run passed every stage). Stage i runs from 10 minutes after
 * the previous one for 9 minutes, from `baseMs`.
 */
const seededRun = (
  runId: EntityId,
  stages: PlanStage[],
  state: ApplicationState,
  baseMs: number,
  now: number
): SeedRun => {
  const target = Math.min(
    Math.max(state.stage, 0),
    Math.max(stages.length - 1, 0)
  );
  const stageStart = (i: number) => baseMs + i * 10 * MINUTE;
  const stageEnd = (i: number) => stageStart(i) + 9 * MINUTE;
  const upTo = (at: (stage: PlanStage, i: number) => MockStageRun) =>
    stages.map((stage, i) =>
      i < target
        ? succeededStage(runId, stage, i, stageStart(i), stageEnd(i))
        : i === target
          ? at(stage, i)
          : pendingStage(stage)
    );
  switch (state.phase) {
    case "Succeeded":
      return {
        status: "Succeeded",
        stageRuns: stages.map((stage, i) =>
          succeededStage(runId, stage, i, stageStart(i), stageEnd(i))
        ),
        completedAt: new Date(
          stages.length > 0 ? stageEnd(stages.length - 1) : baseMs
        ).toISOString(),
      };
    case "Running":
      return {
        status: "Running",
        stageRuns: upTo((stage) =>
          runningStage(stage, Math.min(stageStart(target), now))
        ),
        live: { index: target, since: now },
      };
    case "AwaitingApproval":
      return {
        status: "AwaitingApproval",
        stageRuns: upTo((stage, i) =>
          awaitingStage(runId, stage, i, stageStart(i), stageEnd(i))
        ),
      };
    case "Canceled": {
      // Canceled (`runCancel`) 4 minutes into its stage.
      const end = stageStart(target) + 4 * MINUTE;
      return {
        status: "Canceled",
        stageRuns: upTo((stage) => ({
          ...runningStage(stage, stageStart(target)),
          status: "Canceled",
          completedAt: new Date(end).toISOString(),
          messages: progressMessages(
            stage.name,
            end - stageStart(target),
            stageStart(target)
          ),
        })),
        completedAt: new Date(end).toISOString(),
      };
    }
    case "Failed": {
      const stageRuns = upTo((stage) =>
        failedStage(stage, stageStart(target), stageEnd(target))
      );
      return {
        status: "Failed",
        stageRuns,
        completedAt: new Date(stageEnd(target)).toISOString(),
        failureReason: stageFailureReason(stageRuns[target]),
      };
    }
    default:
      return { status: "Pending", stageRuns: stages.map(pendingStage) };
  }
};

/**
 * The seeded runs of a start: one per application, named as
 * `seededRunName` says, labelled with the start (`seededStartLabel`), each
 * on its target profile that uses the start's Plan (`seedPicksFor`) and in
 * its own state (`runOf`), with its own commits (`ownCommits`).
 */
const seededRecords = (
  template: Pick<
    PlanRunTemplate,
    "id" | "planId" | "planName" | "targetBranch"
  >,
  applications: HubRef[],
  createdAt: string,
  runOf: (application: HubRef) => SeedRun,
  taken: Set<string>
): RunRecord[] => {
  const picks = seedPicksFor(template.planId, applications);
  const plan = mockMigrationPlans.find(({ id }) => id === template.planId);
  const startLabel = seededStartLabel(template.id, createdAt);
  return applications.map((application, position) => {
    const run = runOf(application);
    const name = seededRunName(template, application.id, taken);
    taken.add(name);
    const targetProfileId = picks.get(application.id) ?? null;
    const archetypeId =
      targetProfileId != null
        ? findTargetProfile(targetProfileId)?.archetype.id
        : undefined;
    return {
      ...run,
      name,
      planId: template.planId,
      planName: template.planName,
      application: { id: application.id, name: application.name },
      startLabel,
      targetBranch: template.targetBranch,
      createdAt,
      hashSeed: runNumber(template.id),
      position,
      ...(targetProfileId != null ? { targetProfileId, archetypeId } : {}),
      ...(run.status !== "Pending" ? { startedAt: createdAt } : {}),
      stageRuns: run.stageRuns.map((stage) =>
        ownCommits(stage, application.id, position)
      ),
      skills: resolveRunSkills(
        {
          stages: seedStagesFor(template.planId),
          excludedSkills: plan?.excludedSkills,
        },
        [application.id],
        { targetProfileIds: new Map([[application.id, targetProfileId]]) }
      ),
    };
  });
};

/** A seeded start with every run in its own state, timed from `baseMs`. */
const generateRun = (
  template: PlanRunTemplate,
  applications: HubRef[],
  stateOf: (application: HubRef) => ApplicationState,
  baseMs: number,
  now: number,
  taken: Set<string>
): RunRecord[] =>
  seededRecords(
    template,
    applications,
    hubTimestamp(baseMs),
    (application) =>
      seededRun(
        template.id,
        seedStagesFor(template.planId),
        stateOf(application),
        baseMs,
        now
      ),
    taken
  );

/**
 * A fixture start as-is: every run of it holds the fixture's stages (with
 * the stage snapshot attached to each), so all are where the fixture says.
 */
const fixtureRun = (
  template: PlanRunTemplate,
  taken: Set<string>
): RunRecord[] =>
  seededRecords(
    template,
    template.applications,
    template.startedAt,
    () => {
      const stageRuns = seedStagesFor(template.planId).map(
        (stage): MockStageRun => {
          const content = template.stageRuns.find(
            (sr) => sr.stageId === stage.id
          );
          return content
            ? {
                ...snapshotStage(stage),
                ...JSON.parse(JSON.stringify(content)),
              }
            : pendingStage(stage);
        }
      );
      const failed = stageRuns.find((stage) => stage.status === "Failed");
      return {
        status: template.status,
        stageRuns,
        ...(template.completedAt != null
          ? { completedAt: template.completedAt }
          : {}),
        ...(failed != null
          ? { failureReason: stageFailureReason(failed) }
          : {}),
      };
    },
    taken
  );

const seedWorld = (
  scenario: MockScenario,
  stageNumber: number,
  now: number,
  taken: Set<string> = new Set()
): RunRecord[] => {
  if (SEED_SCENARIOS_WITHOUT_RUNS.includes(scenario)) return [];
  if (scenario === "scale" || scenario === "scaleWide") {
    // The configured runs, then the scale world's (`scale-world.ts`); none
    // before the first start.
    if (scenario === "scaleWide") installScaleWideWorld();
    else installScaleWorld();
    if (stageNumber >= SCALE_FRESH_STAGE) return [];
    const records = [
      ...seedWorld("configured", stageNumber, now, taken),
      ...scaleRunSeeds().flatMap((seed) =>
        generateRun(
          seed.template,
          seed.template.applications,
          (application) => seed.stateOf(application.id),
          now - seed.minutesAgo * MINUTE,
          now,
          taken
        )
      ),
    ];
    if (stageNumber >= SCALE_CANCELED_STAGE) {
      records
        .filter((record) => !isTerminalRunPhase(record.status))
        .forEach((record) => cancelRecord(record, now));
    }
    return records;
  }
  if (!EXECUTION_SCENARIOS.includes(scenario)) {
    // configured, preflightBlocked
    return mockPlanRuns.flatMap((template) => {
      const override = CONFIGURED_OVERRIDES[template.id];
      return override
        ? generateRun(
            template,
            template.applications,
            () => override,
            Date.parse(template.startedAt),
            now,
            taken
          )
        : fixtureRun(template, taken);
    });
  }
  const stage = stageNumber - 1;
  return mockPlanRuns.flatMap((template, runIndex) => {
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
    // Every run of a start is where the scenario puts the start.
    return generateRun(
      template,
      applications,
      () => ({ phase, stage }),
      baseMs,
      now,
      taken
    );
  });
};

const ensureWorld = (): World => {
  const key = worldKey();
  if (!world || world.key !== key) {
    world = {
      key,
      // One clock read, in whole seconds as Hub timestamps are, so a
      // seeded run's duration does not gain a second on some loads.
      records: seedWorld(
        getMockWorld().scenario,
        getMockWorld().stage,
        Math.floor(Date.now() / 1000) * 1000
      ),
    };
  }
  return world;
};

// ---------------------------------------------------------------------------
// Progression: each run on its own clock
// ---------------------------------------------------------------------------

const isGate = (stage: MockStageRun) =>
  stage.requiresApproval &&
  stage.approvedAt == null &&
  db.executionPolicy.interactionMode === "interactive";

const startStage = (run: RunRecord, index: number, at: number) => {
  const stage = run.stageRuns[index];
  run.stageRuns[index] = {
    ...stage,
    status: "Running",
    startedAt: new Date(at).toISOString(),
    messages: [],
    commits: [],
  };
  run.status = "Running";
  run.startedAt ??= hubTimestamp(at);
  run.clock = { index, phase: "running", since: at };
  run.live = { index, since: at };
};

const endRun = (run: RunRecord, at: number) => {
  run.status = "Succeeded";
  run.startedAt ??= hubTimestamp(at);
  run.completedAt = new Date(at).toISOString();
  run.clock = undefined;
  run.live = undefined;
};

/** Moves one timed run forward to `now` (tick on read). */
const advance = (run: RunRecord, now: number) => {
  const runId = String(run.hashSeed);
  const own = (stage: MockStageRun) =>
    ownCommits(stage, run.application?.id ?? 0, run.position);
  while (run.clock) {
    const { clock } = run;
    if (clock.phase === "pending") {
      if (now - clock.since < PENDING_MS) return;
      if (run.stageRuns.length === 0) {
        endRun(run, clock.since + PENDING_MS);
        return;
      }
      startStage(run, clock.index, clock.since + PENDING_MS);
      continue;
    }
    if (now - clock.since < STAGE_MS) return;
    const end = clock.since + STAGE_MS;
    const stage = run.stageRuns[clock.index];
    const definition = { ...stage, id: stage.stageId };
    if (isGate(stage)) {
      run.stageRuns[clock.index] = own(
        awaitingStage(runId, definition, clock.index, clock.since, end)
      );
      run.status = "AwaitingApproval";
      run.clock = undefined;
      run.live = undefined;
      return;
    }
    run.stageRuns[clock.index] = {
      ...own(succeededStage(runId, definition, clock.index, clock.since, end)),
      ...(stage.approvedAt != null ? { approvedAt: stage.approvedAt } : {}),
    };
    if (clock.index + 1 < run.stageRuns.length) {
      startStage(run, clock.index + 1, end);
    } else {
      endRun(run, end);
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

/**
 * The run's target profile and archetype as its start sent them, with
 * current names (a profile or archetype deleted since keeps the id as its
 * name).
 */
const presentTargetProfile = (
  run: RunRecord
): Pick<MockPlanRun, "targetProfile" | "archetype"> => {
  if (run.targetProfileId === undefined) return {};
  if (run.targetProfileId === null) return { targetProfile: null };
  const found = findTargetProfile(run.targetProfileId);
  const archetype =
    run.archetypeId != null ? findArchetype(run.archetypeId) : undefined;
  return {
    targetProfile: {
      id: run.targetProfileId,
      name: found?.profile.name ?? `#${run.targetProfileId}`,
    },
    ...(run.archetypeId != null
      ? {
          archetype: {
            id: run.archetypeId,
            name: archetype?.name ?? `#${run.archetypeId}`,
          },
        }
      : {}),
  };
};

/** A run with current names and a live stage's messages so far. */
const presentRun = (run: RunRecord, now = Date.now()): MockPlanRun => ({
  name: run.name,
  plan: resolvePlanRef({ id: run.planId, name: run.planName }),
  ...(run.application != null
    ? {
        application: {
          id: run.application.id,
          name:
            findApplication(run.application.id)?.name ?? run.application.name,
        },
      }
    : {}),
  status: run.status,
  targetBranch: run.targetBranch,
  createdAt: run.createdAt,
  ...(run.startedAt != null ? { startedAt: run.startedAt } : {}),
  ...(run.completedAt != null ? { completedAt: run.completedAt } : {}),
  ...(run.startLabel != null ? { startLabel: run.startLabel } : {}),
  ...(run.failureReason != null ? { failureReason: run.failureReason } : {}),
  ...presentTargetProfile(run),
  ...(run.gateway != null ? { modelId: run.gateway } : {}),
  ...(run.excludedSkills != null
    ? {
        excludedSkills: run.excludedSkills
          .map(resolveSkillRef)
          .sort((a, b) => a.name.localeCompare(b.name)),
      }
    : {}),
  ...(run.skills != null ? { skills: presentSkillsByStage(run.skills) } : {}),
  stageRuns: run.stageRuns.map((stageRun, index) => ({
    ...stageRun,
    agent: resolveAgentRef(stageRun.agent),
    messages:
      run.live?.index === index && stageRun.status === "Running"
        ? // Revealed by the time since the stage became live, stamped from
          // its start, as its transcript is.
          progressMessages(
            stageRun.name,
            now - run.live.since,
            Date.parse(stageRun.startedAt ?? "") || run.live.since
          )
        : stageRun.messages,
  })),
  position: run.position,
});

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
 * Since when a stage waits (the proposed `awaitingDecision.since`): its last
 * agent message, or its start when it has none.
 */
const waitingSince = (stage: MockStageRun) =>
  lastAgentMessageAt(stage) ?? stage.startedAt;

/**
 * What a waiting stage keeps once decided, or once its run is canceled: its
 * agent's work ended when the wait began.
 */
const waitedTimes = (stage: MockStageRun) => {
  const since = waitingSince(stage);
  return { completedAt: since, awaitingSince: since };
};

/**
 * A run as it is served: its stages without their messages, a waiting
 * stage with since when it waits.
 */
export const servedRun = ({
  position: _position,
  ...run
}: MockPlanRun): PlanRun => ({
  ...run,
  stageRuns: run.stageRuns.map((stage) => {
    const { messages: _messages, rejectedAt: _rejectedAt, ...stageRun } = stage;
    const since =
      stage.status === "AwaitingApproval" ? waitingSince(stage) : undefined;
    return since != null ? { ...stageRun, awaitingSince: since } : stageRun;
  }),
});

// ---------------------------------------------------------------------------
// Plan run API
// ---------------------------------------------------------------------------

/**
 * The runs with their stage messages: those started in the session, newest
 * first, then the seeded ones in seed order. The Hub lists by name; nothing
 * shown depends on the order (tables sort, the latest run is
 * `compareRunCreation`'s).
 */
export const listRunsWithMessages = (): MockPlanRun[] =>
  records().map((record) => presentRun(record));

/** The record of run `name`, if there is one (after the runs advance). */
const findRun = (name: string) =>
  records().find((candidate) => candidate.name === name);

const findRecord = (name: string) => {
  const record = findRun(name);
  if (!record)
    throw notFound(`agentworkflowruns.konveyor.io "${name}" not found`);
  return record;
};

/** True when run `name` exists. */
export const hasRun = (name: string) => findRun(name) != null;

/** One run with its stage messages. */
export const getRunWithMessages = (name: string): MockPlanRun =>
  presentRun(findRecord(name));

/**
 * What run `name` was posted with: its labels and `spec.params`.
 */
export const workflowRunInputsOf = (
  name: string
): Readonly<Pick<RunRecord, "labels" | "params">> => {
  const run = ensureWorld().records.find(
    (candidate) => candidate.name === name
  );
  return { labels: run?.labels, params: run?.params };
};

/**
 * When the given stage of run `name` became its live stage (ms since the
 * epoch), the clock its progress messages are revealed by. Undefined
 * unless the stage is Running and live. For mocks that grow content over
 * time the same way (`observability.ts`). It writes no state of its own;
 * like every read, `records()` advances the runs first.
 */
export const getStageLiveSince = (
  name: string,
  stageId: EntityId
): number | undefined => {
  const live = findRun(name);
  if (live?.live == null) return undefined;
  const stage = live.stageRuns[live.live.index];
  return stage?.stageId === stageId && stage.status === "Running"
    ? live.live.since
    : undefined;
};

export const runsUsingPlan = (planId: EntityId) =>
  records().filter((record) => record.planId === planId);

/** What a stage's agent run says when a reviewer rejected its proposal. */
export const REJECTED_OUTPUT =
  "The migration request was rejected during review.";

/**
 * A decision on a stage, as the proposed approval route (`stageApproval`)
 * takes it. The same decision again changes nothing. Any other decision on a
 * stage that does not wait is a 409.
 */
export const decideWorkflowRun = (
  name: string,
  stageId: EntityId,
  decision: "approve" | "reject"
): void => {
  const run = findRecord(name);
  const index = run.stageRuns.findIndex((sr) => sr.stageId === stageId);
  if (index === -1) {
    throw notFound(`Stage "${stageId}" not found in workflow run "${name}".`);
  }
  const stage = run.stageRuns[index];
  if (stage.status !== "AwaitingApproval") {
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
  }
  const now = Date.now();
  const at = new Date(now).toISOString();
  if (decision === "approve") {
    run.stageRuns[index] = {
      ...stage,
      ...waitedTimes(stage),
      status: "Succeeded",
      approvedAt: at,
    };
    if (index + 1 < run.stageRuns.length) startStage(run, index + 1, now);
    else endRun(run, now);
    return;
  }
  run.stageRuns[index] = {
    ...stage,
    ...waitedTimes(stage),
    status: "Failed",
    rejectedAt: at,
    output: REJECTED_OUTPUT,
  };
  run.status = "Failed";
  run.completedAt = at;
  run.failureReason = stageFailureReason(run.stageRuns[index]);
  run.clock = undefined;
  run.live = undefined;
};

/**
 * Cancels run `name`, as the proposed cancel route takes it (`runCancel`):
 * the running stage ends Canceled with the agent messages it had so far, a
 * stage waiting for a decision keeps its agent's outcome (Succeeded), later
 * stages never start (they stay Pending, "Not run"), and
 * the run ends Canceled now and stops advancing. A Pending run ends before
 * its first stage. A run that has ended is left as it is, as the Hub
 * discards a cancel of an ended task; 404 for an unknown run.
 */
export const cancelWorkflowRun = (name: string): void => {
  const run = findRecord(name);
  if (isTerminalRunPhase(run.status)) return;
  cancelRecord(run, Date.now());
};

/** Cancels a run that has not ended at `now`, as `cancelWorkflowRun` says. */
const cancelRecord = (run: RunRecord, now: number) => {
  const at = new Date(now).toISOString();
  run.stageRuns = run.stageRuns.map((stage, index) => {
    // A stage waiting for a decision had finished its agent's work when it
    // began to wait: it keeps that outcome, Succeeded then, and only the run
    // is canceled.
    if (stage.status === "AwaitingApproval") {
      return { ...stage, ...waitedTimes(stage), status: "Succeeded" };
    }
    if (stage.status !== "Running") return stage;
    const messages =
      run.live?.index === index
        ? progressMessages(
            stage.name,
            now - run.live.since,
            Date.parse(stage.startedAt ?? "") || run.live.since
          )
        : stage.messages;
    return { ...stage, status: "Canceled", completedAt: at, messages };
  });
  run.status = "Canceled";
  run.completedAt = at;
  run.clock = undefined;
  run.live = undefined;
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
    a.name.localeCompare(b.name, undefined, { numeric: true });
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
 * The applications counted by `planImpact`, as refs in name order: the
 * applications of the Plan's migration paths as served
 * (`catalog.presentPlan`, `fromMigrationPaths`), which the client reads as
 * the plan's `applicationImpact`.
 */
export const planApplications = (planId: EntityId): HubRef[] =>
  portfolioApplications()
    .filter((application) => pathsUsingPlan(application, planId).length > 0)
    .map(({ id, name }) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name));

// ---------------------------------------------------------------------------
// Application migration view
// ---------------------------------------------------------------------------

/** The application's latest run, as the client picks it (`compareRunCreation`). */
const latestRecordFor = (applicationId: number) =>
  latestRun(
    records().filter((record) => record.application?.id === applicationId),
    (record) => record
  );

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

/**
 * Why no run can target an application, in the words of the proposed
 * `applicationmigrations` route.
 */
const RUN_BLOCKER_REASONS: Record<ApplicationRunBlocker["kind"], string> = {
  noRepository: "The application has no source repository.",
  unsupportedRepository:
    "The application's repository is not a Git repository. Plan runs support only Git.",
  noCredential:
    "The application has no source credential to push with. Attach a Source Control credential that can push to its repository, or set one as the default.",
};

/**
 * The preflight of an application no run holds: blocked when no run can
 * target it (`applicationRunBlocker`, with the Hub's identities, in the
 * composed view's order), else the scenario's. A run that ended, failed or
 * succeeded, does not hold it: the Hub takes another run for it.
 */
const applicationPreflight = (
  application: Application
): Pick<ApplicationMigrationView, "preflight" | "preflightReason"> => {
  const blocker = applicationRunBlocker(application, mockIdentities);
  return blocker != null
    ? {
        preflight: "blocked",
        preflightReason: RUN_BLOCKER_REASONS[blocker.kind],
      }
    : scenarioPreflight(application);
};

const stageExecution = (
  planId: EntityId,
  stageRun: MockStageRun
): ApplicationMigrationStageExecution => ({
  stageName: stageRun.name,
  phase: stageRun.status,
  summary:
    stageRun.status === "Failed"
      ? (stageRun.output ?? PLAN_FAILURE_DETAILS[planId]?.summary)
      : undefined,
  evidence:
    stageRun.status === "Failed"
      ? PLAN_FAILURE_DETAILS[planId]?.evidence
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
 * The application's skills on its default path (`defaultPathOf`): `skills`
 * per stage of the path's Plan, and its every-stage group with the path's
 * target profile. Without a default path, only its archetypes' and its own.
 */
const applicationSkillsFor = (
  application: Application
): Pick<ApplicationMigrationView, "skills"> => {
  const path = defaultPathOf(application);
  return {
    skills: resolveRunSkills(path?.plan ?? { stages: [] }, [application.id], {
      targetProfileIds: new Map([[application.id, path?.profile.id ?? null]]),
    }),
  };
};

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
 * `planRunPlan`, beside `planRun`. What the run tells is its latest run's. The skills are the default
 * Plan's for this application (only the context skills without a default).
 */
export const getApplicationMigration = (
  application: Application
): ApplicationMigrationView => {
  const record = latestRecordFor(application.id);
  const configured = migrationPathsOf(application).some(
    (path) => path.plan != null
  );
  if (!record) {
    // Not configured never blocks a start: a run may use no target profile.
    return {
      configured,
      ...migrationChain(application),
      ...applicationPreflight(application),
      intervention: "none",
      ...applicationSkillsFor(application),
      stages: [],
      updatedAt: "2026-09-01T08:30:00Z",
    };
  }

  const run = presentRun(record);
  const { stageRuns, status } = run;
  const awaiting = stageRuns.find((sr) => sr.status === "AwaitingApproval");
  const active =
    awaiting ??
    stageRuns.find(
      (sr) =>
        sr.status === "Running" ||
        sr.status === "Failed" ||
        sr.status === "Canceled"
    ) ??
    (status === "Succeeded" ? stageRuns[stageRuns.length - 1] : undefined);
  const isActive = !isTerminalRunPhase(status);
  const repositoryUrl = application.repository?.url;
  return {
    // Configured means a path has a plan for the next run, run or not.
    configured,
    ...migrationChain(application),
    planRun: { id: run.name, name: run.name },
    planRunPlan: run.plan,
    ...(isActive
      ? {
          preflight: "blocked" as const,
          preflightReason: `${run.name} is already in progress for this application.`,
        }
      : applicationPreflight(application)),
    runPhase: status === "AwaitingApproval" ? "Running" : status,
    currentStage: active?.name,
    intervention: awaiting ? "actionRequired" : "none",
    ...applicationSkillsFor(application),
    result:
      status === "Succeeded"
        ? {
            repositoryName: application.name,
            targetBranch: record.targetBranch,
            branchUrl: repositoryUrl
              ? `${repositoryUrl}/tree/${encodeURIComponent(record.targetBranch)}`
              : undefined,
            commits: stageRuns.flatMap((sr) =>
              (sr.commits ?? []).map((commit) => ({
                ...commit,
                url: repositoryUrl
                  ? `${repositoryUrl}/commit/${commit.hash}`
                  : commit.url,
              }))
            ),
          }
        : undefined,
    stages: stageRuns.map((sr) => stageExecution(record.planId, sr)),
    startedAt: run.startedAt ?? run.createdAt,
    updatedAt: run.completedAt ?? run.startedAt ?? run.createdAt,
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
// Start and removal: one AgentWorkflowRun per plan run
// ---------------------------------------------------------------------------

/** The seed of a started run's commit hashes: after every run's there is. */
const nextHashSeed = () =>
  records().reduce((max, record) => Math.max(max, record.hashSeed), 0) + 1;

/** What one AgentWorkflowRun starts with. */
export interface WorkflowRunStartInput {
  /** Its name, as the Hub routes gave it. */
  name: string;
  planId: EntityId;
  /** Its application; none for a run posted without one. */
  applicationId?: number;
  targetBranch: string;
  /** Its start's label value. */
  startLabel?: string;
  /** Every label it was posted with. */
  labels?: Record<string, string>;
  gateway?: string;
  params?: Record<string, string>;
  /** Skills the run excludes on top of its Plan's, for every origin. */
  excludedSkillIds?: readonly EntityId[];
  /**
   * The target profile the start sent (`spec.targetProfile`): undefined
   * none, null "none". Never inferred from the target profiles' plans.
   */
  targetProfileId?: number | null;
  /** The archetype the start sent with it (`spec.archetype`). */
  archetypeId?: number;
}

/**
 * The run's snapshot: the skills each stage gets (resolved with its
 * application's target profile and the run's own exclusions) with one
 * every-stage group for its application, and the exclusions its snapshot
 * lists, in name order.
 */
const snapshotChoices = (record: RunRecord) => {
  const plan = record.snapshot ?? { stages: [] };
  const applicationIds =
    record.application != null ? [record.application.id] : [];
  const skills = resolveRunSkills(plan, applicationIds, {
    targetProfileIds: new Map(
      applicationIds.map((id) => [id, record.targetProfileId ?? null])
    ),
    excludedSkillIds: record.excludedSkillIds,
  });
  const listed = resolvedSkillIds(skills);
  const excludedSkills = [...(record.excludedSkillIds ?? [])]
    .filter((skillId) => listed.has(skillId))
    .flatMap((skillId) => {
      const skill = db.skills.find((candidate) => candidate.id === skillId);
      return skill != null ? [{ id: skill.id, name: skill.name }] : [];
    })
    .sort((a, b) => a.name.localeCompare(b.name));
  record.skills = skills;
  if (excludedSkills.length > 0) record.excludedSkills = excludedSkills;
  else delete record.excludedSkills;
};

/**
 * Starts run `input.name`, Pending, with a snapshot of its Plan and skills. As
 * on the Hub, an unknown application or Plan is not refused: the run of an
 * unknown Plan has failed, with no stages. A proposed target profile or
 * archetype that does not fit the run is refused with a 400.
 */
export const startWorkflowRun = (input: WorkflowRunStartInput): void => {
  const plan =
    getMockWorld().scenario === "initial" && isSeeded("plans", input.planId)
      ? undefined
      : db.plans.find((candidate) => candidate.id === input.planId);
  const application =
    input.applicationId != null
      ? portfolioApplications().find(
          (candidate) => candidate.id === input.applicationId
        )
      : undefined;
  const targetProfileId =
    input.targetProfileId !== undefined && application != null
      ? targetProfilePickOf(
          input.targetProfileId === null ? null : { id: input.targetProfileId },
          application,
          "spec.targetProfile"
        )
      : undefined;
  if (input.targetProfileId != null && application == null) {
    throw badRequest(
      "spec.targetProfile: a run with no known application has no target profile."
    );
  }
  if (
    plan != null &&
    targetProfileId != null &&
    assignedPlanFor(targetProfileId)?.id !== plan.id
  ) {
    const profile = findTargetProfile(targetProfileId)?.profile;
    throw badRequest(
      `spec.targetProfile: target profile "${profile?.name ?? targetProfileId}" does not use migration plan "${plan.name}".`
    );
  }
  if (input.archetypeId != null) {
    const owner =
      targetProfileId != null ? findTargetProfile(targetProfileId) : undefined;
    if (owner == null || owner.archetype.id !== input.archetypeId) {
      throw badRequest(
        `spec.archetype: archetype "${input.archetypeId}" does not own the run's target profile.`
      );
    }
  }
  const now = Date.now();
  const position =
    input.startLabel != null
      ? records().filter((record) => record.startLabel === input.startLabel)
          .length
      : 0;
  const snapshot: Pick<StoredPlan, "stages" | "excludedSkills"> = JSON.parse(
    JSON.stringify({
      stages: plan?.stages ?? [],
      excludedSkills: plan?.excludedSkills,
    })
  );
  const stages = [...snapshot.stages].sort((a, b) => a.order - b.order);
  const record: RunRecord = {
    name: input.name,
    planId: input.planId,
    planName: plan?.name ?? input.planId,
    ...(input.applicationId != null
      ? {
          application: {
            id: input.applicationId,
            name: application?.name ?? `#${input.applicationId}`,
          },
        }
      : {}),
    ...(input.startLabel != null ? { startLabel: input.startLabel } : {}),
    ...(input.labels != null && Object.keys(input.labels).length > 0
      ? { labels: { ...input.labels } }
      : {}),
    targetBranch: input.targetBranch,
    createdAt: hubTimestamp(now),
    hashSeed: nextHashSeed(),
    position,
    ...(targetProfileId !== undefined ? { targetProfileId } : {}),
    ...(input.archetypeId != null ? { archetypeId: input.archetypeId } : {}),
    ...(input.gateway ? { gateway: input.gateway } : {}),
    ...(input.params != null && Object.keys(input.params).length > 0
      ? { params: { ...input.params } }
      : {}),
    ...(plan != null
      ? {
          status: "Pending",
          clock: {
            index: 0,
            phase: "pending",
            since: now + staggerOf(position),
          },
        }
      : {
          status: "Failed",
          completedAt: hubTimestamp(now),
          failureReason: `AgentWorkflow "${input.planId}" not found`,
        }),
    stageRuns: stages.map((stage) =>
      pendingStage({ ...stage, agent: resolveAgentRef(stage.agent) })
    ),
    snapshot,
    ...(input.excludedSkillIds != null && input.excludedSkillIds.length > 0
      ? { excludedSkillIds: new Set(input.excludedSkillIds) }
      : {}),
  };
  if (plan != null) snapshotChoices(record);
  ensureWorld().records.unshift(record);
};

/** Deletes run `name`. Nothing happens for an unknown name. */
export const removeWorkflowRun = (name: string): void => {
  const current = ensureWorld();
  current.records = current.records.filter((record) => record.name !== name);
};
