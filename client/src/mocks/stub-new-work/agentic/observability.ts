/**
 * The AgentRun, transcript and container logs of every started stage and every
 * agent test run, generated from the runs of `execution.ts` and the test runs
 * of the catalog. It has no state of its own: the same stage, status and times
 * give the same content.
 *
 * One script per stage drives all three, so they agree: ACP frames and log
 * lines over `OBSERVABILITY_SCRIPT_MS`. A running stage shows the script up to
 * the time since it became live. One that ended before the script did keeps
 * what it had shown and adds the closing part, so what a page has read does
 * not change.
 *
 * Some stages show a special case: `DANGER_STAGE`, `LONG_LOG_STAGE`,
 * `GAP_STAGE`, and those on a model of `UNMETERED_MODEL_IDS`. A stage in
 * approve mode is not recorded.
 */
import {
  AGENT_RUN_CONTAINERS,
  AgentRunLogSource,
  AgentRunRecordingStatus,
  AgentRunTranscript,
  AgentRunUsage,
  EntityId,
  HubRef,
  ModelProjection,
  RECORDING_SKIP_REASONS,
  RunStatus,
  SkillLoadPolicy,
  StageMessage,
  StageSkill,
  isTerminalRunPhase,
} from "@app/agentic";
import {
  NO_PUSH_ENV,
  RecordedTranscriptLine,
  START_LABEL,
  foldTranscript,
  toResourceName,
  toRuntimeProviderId,
} from "@app/agentic/adapters";
import { GOOSE_UPDATE_METHOD, PLAN_META_KEY } from "@app/api/agentic/acp";
import type * as Crd from "@app/api/agentic/contract";
import {
  ACP_READY_CONDITION,
  APPLICATION_LABEL,
  MANAGED_BY_LABEL,
  RUN_ENV,
  VERIFICATION_REASONS,
  VERIFIED_CONDITION,
} from "@app/api/agentic/contract";
import {
  PROVIDER_LABEL,
  type ProposedAgentRun,
  type RunUsage,
} from "@app/api/agentic/proposed";

import { getAgentTestRun } from "./catalog";
import { toAgentRunSkills, toPhase } from "./crd/execution-inverse";
import { badRequest, db, findApplication, notFound } from "./db";
import * as execution from "./execution";
import {
  type MockAgentTestRun,
  type MockPlanRun,
  type MockStageRun,
  TEST_RUN_FAILURE,
  mockAgentTestRuns,
  mockAgents,
  mockGateways,
  mockProviders,
} from "./fixtures";
import { resolveSkillsByStage } from "./skill-resolution";

// ---------------------------------------------------------------------------
// Timing and seeded-state knobs
// ---------------------------------------------------------------------------

/** Length of one stage's script: live stages grow for this long, then plateau. */
export const OBSERVABILITY_SCRIPT_MS = 150_000;
const FIRST_STEP_MS = 2_000;
const STEP_MS = 4_800;
const STEP_COUNT = 30;
const FINISH_MS = 146_000;
/** The sandbox passes its readiness probe this long after the stage starts. */
const ACP_READY_AFTER_MS = 3_000;

/**
 * The stages with a story of their own, by plan and stage name (a stage
 * name is unique only within its plan): Java EE to Quarkus's Validate
 * nears its context window, and its Migrate has the long log and the
 * transcript gap.
 */
const DANGER_STAGE = { planId: "java-ee-to-quarkus", stageId: "validate" };
const LONG_LOG_STAGE = { planId: "java-ee-to-quarkus", stageId: "migrate" };
const GAP_STAGE = LONG_LOG_STAGE;
const isStage = (
  run: MockPlanRun,
  stage: MockStageRun,
  { planId, stageId }: { planId: EntityId; stageId: EntityId }
) => run.plan.id === planId && stage.stageId === stageId;
/** Models whose runtime reports no context occupancy. */
const UNMETERED_MODEL_IDS: ReadonlySet<EntityId> = new Set(["4"]);
/** Lines of build output in the long log, on top of the script's own lines. */
export const LONG_LOG_LINES = 24_000;
const GAP_STEPS = { from: 12, to: 16 };
const MAX_TURNS = 150;
/** The harness sends its plan on the first turn, then on every so many. */
const PLAN_STRIDE = Math.ceil(MAX_TURNS / 20);
const NAMESPACE = "konveyor-tackle";
/** A secret the agent prints: in the live log, masked in the saved copy. */
const PROXY_PASSWORD = "mock-proxy-password";
const SANDBOX_STARTUP_MS = 5_000;

const CONTEXT_WINDOWS: Record<string, number> = {
  "claude-3-7-sonnet": 200_000,
  "gpt-4o": 128_000,
  "llama3.3:70b": 131_072,
  "granite-code-20b": 8_192,
  "gemini-2.5-pro": 1_048_576,
};
const DEFAULT_CONTEXT_WINDOW = 128_000;

/** USD per million tokens (input, output); absent = the runtime reports no cost. */
const PRICES: Record<string, [number, number]> = {
  "claude-3-7-sonnet": [3, 15],
  "gpt-4o": [2.5, 10],
  "gemini-2.5-pro": [1.25, 10],
};

// ---------------------------------------------------------------------------
// Deterministic helpers
// ---------------------------------------------------------------------------

/** FNV-1a: a stable 32-bit hash for picking and jittering content. */
const hash = (text: string) => {
  let value = 2166136261;
  for (let i = 0; i < text.length; i++) {
    value ^= text.charCodeAt(i);
    value = Math.imul(value, 16777619);
  }
  return value >>> 0;
};

const pick = <T>(items: readonly T[], seed: string): T =>
  items[hash(seed) % items.length];

const between = (seed: string, low: number, high: number) =>
  low + (hash(seed) % (high - low + 1));

const fakeUid = (seed: string) => {
  const hex = [0, 1, 2, 3]
    .map((part) => hash(`${seed}:${part}`).toString(16).padStart(8, "0"))
    .join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
};

// ---------------------------------------------------------------------------
// Stage context
// ---------------------------------------------------------------------------

interface StageGateway {
  model: ModelProjection;
  contextWindow: number;
  metered: boolean;
  price?: [number, number];
  resource: Crd.Gateway;
}

interface Timeline {
  /** Time of script ms 0. */
  start: number;
  /** Real ms per script ms. */
  scale: number;
  /** Script ms visible now (everything for a stage that stopped). */
  visibleUntil: number;
  /**
   * A stage that stopped before its script could run (shorter than the
   * script, like the 4 s stages of a run started in the mock): script
   * ms where it stopped. The script after it is hidden, except its closing
   * part (from `FINISH_MS`), which is stamped at the stage's end.
   */
  cutAt?: number;
}

interface StageContext {
  /** The plan run (workflow run) this agent run is a stage of. */
  run: MockPlanRun;
  stage: MockStageRun;
  index: number;
  name: string;
  /** The application this agent run works on; none for a run that names none. */
  application?: HubRef;
  /** This agent run's phase: its stage's status. */
  phase: RunStatus;
  completedAt?: string;
  /** `terminationData.stopReason` source: the stage's output. */
  output?: string;
  gateway: StageGateway;
  approve: boolean;
  /** The pod exists: Running or AwaitingApproval. */
  live: boolean;
  terminal: boolean;
  timeline: Timeline;
  /** Set for an agent test run: the run this context plays. */
  testRun?: MockAgentTestRun;
}

/** Where a run finds the Hub: what the Hub sets as `HUB_BASE_URL` on it. */
export const HUB_URL = "http://tackle-hub.konveyor-tackle.svc:8080";

/** Kubernetes name limit. */
const MAX_NAME = 63;

/** `head` cut to leave room for `tail`, then `tail`: at most 63 characters. */
const withTail = (head: string, tail: string) =>
  `${toResourceName(head, MAX_NAME - tail.length)}${tail}`;

/**
 * The agent run names of one workflow run, by stage index: the
 * controller's `{workflow run}-{stage}`, with the stage's name slug (its
 * position when it has none) and `-{n}` for a repeated stage name, cut to
 * 63 characters, never a suffix. Names that still collide with an earlier
 * one after a cut get `-{stage}-{n}`.
 */
const agentRunNames = (run: MockPlanRun): string[] => {
  const seen = new Set<string>();
  const slugs = run.stageRuns.map(
    (stage, index) => toResourceName(stage.name) || String(index + 1)
  );
  return slugs.map((slug, index) => {
    const repeat = slugs.indexOf(slug) === index ? "" : `-${index + 1}`;
    const name = withTail(`${run.name}-${slug}`, repeat);
    let unique = name;
    for (let n = 2; seen.has(unique); n++) {
      unique = withTail(name, `-${index + 1}-${n}`);
    }
    seen.add(unique);
    return unique;
  });
};

/**
 * The skills this stage's agent loads for its application, once each, with
 * how it loads them: the stage's own group of the run's skills snapshot
 * (`stageId`) and its every-stage group, without the rows the plan
 * excluded. A run without a snapshot stages nothing.
 */
const stagedSkills = (
  run: MockPlanRun,
  stage: MockStageRun
): { name: string; loadPolicy: SkillLoadPolicy }[] => {
  const { skills } = run;
  const rows = [
    ...(skills?.stages.find((group) => group.stageId === stage.stageId)
      ?.skills ?? []),
    ...(skills?.everyStage.flatMap((group) => group.skills) ?? []),
  ].filter((row) => !row.excluded);
  const staged = new Map<
    string,
    { name: string; loadPolicy: SkillLoadPolicy }
  >();
  rows.forEach(({ skill, loadPolicy }) => {
    if (!staged.has(skill.id)) {
      staged.set(skill.id, { name: skill.name, loadPolicy });
    }
  });
  return [...staged.values()];
};

const isStarted = (stage: MockStageRun) =>
  stage.status !== "Pending" && stage.startedAt != null;

/** The gateway a stage runs on: the one its run names, else its Agent's. */
const gatewayFor = (stage: MockStageRun, named?: string): StageGateway => {
  const agent =
    mockAgents.find((candidate) => candidate.id === stage.agent.id) ??
    db.agents.find((candidate) => candidate.id === stage.agent.id);
  const modelId = named ?? agent?.model.id ?? "1";
  const model =
    mockGateways.find((candidate) => candidate.id === modelId) ??
    db.models.find((candidate) => candidate.id === modelId) ??
    mockGateways[0];
  const provider =
    mockProviders.find((candidate) => candidate.id === model.provider.id) ??
    db.providers.find((candidate) => candidate.id === model.provider.id);
  const contextWindow = CONTEXT_WINDOWS[model.model] ?? DEFAULT_CONTEXT_WINDOW;
  const name = toResourceName(model.name);
  return {
    model,
    contextWindow,
    metered: !UNMETERED_MODEL_IDS.has(model.id),
    price: PRICES[model.model],
    resource: {
      apiVersion: "konveyor.io/v1alpha1",
      kind: "Gateway",
      metadata: {
        name,
        namespace: NAMESPACE,
        ...(provider != null
          ? { labels: { [PROVIDER_LABEL]: provider.id } }
          : {}),
      },
      spec: {
        // The runtime id the Provider's type resolves to.
        provider: toRuntimeProviderId(provider?.providerType ?? "openai"),
        endpoint: provider?.endpoint ?? model.endpoint ?? "",
        credentialRef: { secretName: `${name}-credentials`, key: "api-key" },
        model: { name: model.model, contextWindow },
      },
    },
  };
};

/** The stage's last message time, of those at or before `limit` if given. */
const lastMessageAt = (stage: MockStageRun, limit?: string) =>
  stage.messages?.reduce<string | undefined>(
    (latest, message) =>
      (limit == null || message.timestamp <= limit) &&
      (latest == null || message.timestamp > latest)
        ? message.timestamp
        : latest,
    undefined
  );

const timelineFor = (
  run: MockPlanRun,
  stage: MockStageRun,
  now: number
): Timeline => {
  const phase = stage.status;
  const completedAt = stage.completedAt;
  const started = Date.parse(
    stage.startedAt ?? run.startedAt ?? new Date(now).toISOString()
  );
  if (phase === "Running") {
    // Stamped from the stage's start, revealed as time passes since it
    // became live: a seeded stage that started before the page loaded
    // still begins its transcript and log at its start.
    const since =
      execution.getStageLiveSince(run.name, stage.stageId) ?? started;
    return { start: started, scale: 1, visibleUntil: Math.max(0, now - since) };
  }
  const endIso =
    phase === "AwaitingApproval" ? lastMessageAt(stage) : completedAt;
  const end = endIso != null ? Date.parse(endIso) : NaN;
  const duration = Number.isNaN(end)
    ? OBSERVABILITY_SCRIPT_MS
    : Math.max(end - started, 1000);
  // Never faster than real time: what a reader saw while the stage ran keeps
  // its times and its place, so the log stays append-only (the hooks read
  // it by byte offset) and the transcript times still match its lines.
  if (duration < OBSERVABILITY_SCRIPT_MS) {
    return {
      start: started,
      scale: 1,
      visibleUntil: Infinity,
      cutAt: duration,
    };
  }
  return {
    start: started,
    scale: duration / OBSERVABILITY_SCRIPT_MS,
    visibleUntil: Infinity,
  };
};

const contextFor = (
  run: MockPlanRun,
  index: number,
  name: string,
  now: number
): StageContext => {
  const stage = run.stageRuns[index];
  const terminal = isTerminalRunPhase(stage.status);
  return {
    run,
    stage,
    index,
    name,
    ...(run.application != null ? { application: run.application } : {}),
    phase: stage.status,
    completedAt: stage.completedAt,
    output: stage.output,
    gateway: gatewayFor(stage, run.modelId),
    approve: stage.requiresApproval,
    live: !terminal,
    terminal,
    timeline: timelineFor(run, stage, now),
  };
};

/** Every started stage of a run, one agent run each, in stage order. */
const startedStages = (run: MockPlanRun, now: number): StageContext[] => {
  const names = agentRunNames(run);
  return run.stageRuns.flatMap((stage, index) =>
    isStarted(stage) ? [contextFor(run, index, names[index], now)] : []
  );
};

/** The stage a test run's script plays: a test run is in no plan. */
const TEST_RUN_STAGE_ID = "test-run";
/** How long a test run started in the mock runs (catalog: 3 s). */
const STARTED_TEST_RUN_MS = 3_000;

/**
 * A test run as a run of one stage on its application, whose instructions
 * are the task. It stages the agent's own skills and its collections', then
 * the added ones (the proposed run-level skills field). A seeded test run
 * ran the whole script; one started in the mock stopped after 3 s.
 */
const testRunContext = (
  testRun: MockAgentTestRun & { startedAt: string },
  now: number
): StageContext => {
  const isSeeded = mockAgentTestRuns.some(({ id }) => id === testRun.id);
  const completedAt = isTerminalRunPhase(testRun.phase)
    ? new Date(
        Date.parse(testRun.startedAt) +
          (isSeeded ? OBSERVABILITY_SCRIPT_MS : STARTED_TEST_RUN_MS)
      ).toISOString()
    : undefined;
  const name = "Test run";
  const [agentGroup] = resolveSkillsByStage({
    stages: [
      {
        agentId: testRun.agent.id,
        agentName: testRun.agent.name,
        name,
        stageId: TEST_RUN_STAGE_ID,
      },
    ],
    context: { kind: "applications", applicationIds: [] },
  }).stages;
  const added = (testRun.addedSkills ?? []).map((skill): StageSkill => ({
    skill,
    loadPolicy:
      db.skills.find((candidate) => candidate.id === skill.id)?.loadPolicy ??
      "skill",
    from: [],
    excluded: false,
  }));
  const stage: MockStageRun = {
    stageId: TEST_RUN_STAGE_ID,
    name,
    agent: testRun.agent,
    instructions: testRun.task,
    requiresApproval: false,
    order: 1,
    status: testRun.phase,
    startedAt: testRun.startedAt,
    completedAt,
    ...(testRun.phase === "Failed"
      ? { output: testRun.failureReason ?? TEST_RUN_FAILURE }
      : {}),
  };
  const run: MockPlanRun = {
    name: testRun.id,
    plan: { id: "", name: "" },
    ...(testRun.application != null
      ? { application: testRun.application }
      : {}),
    status: testRun.phase,
    targetBranch: testRun.targetBranch ?? "",
    createdAt: testRun.startedAt,
    startedAt: testRun.startedAt,
    ...(completedAt != null ? { completedAt } : {}),
    modelId: testRun.modelId,
    stageRuns: [stage],
    skills: {
      stages: [{ ...agentGroup, skills: [...agentGroup.skills, ...added] }],
      everyStage: [],
    },
    position: 0,
  };
  return { ...contextFor(run, 0, testRun.id, now), testRun };
};

const findAgentRun = (name: string, now = Date.now()): StageContext => {
  for (const run of execution.listRunsWithMessages()) {
    const index = agentRunNames(run).indexOf(name);
    if (index !== -1 && isStarted(run.stageRuns[index])) {
      return contextFor(run, index, name, now);
    }
  }
  const testRun = getAgentTestRun(name);
  // One that has not started, or failed before it did, has no pod.
  if (testRun?.startedAt != null && testRun.phase !== "Pending") {
    return testRunContext({ ...testRun, startedAt: testRun.startedAt }, now);
  }
  throw notFound(`Agent run "${name}" not found.`);
};

const timeAt = ({ timeline }: StageContext, rel: number) => {
  const shown =
    timeline.cutAt != null && rel >= FINISH_MS ? timeline.cutAt : rel;
  return new Date(
    Math.round(timeline.start + shown * timeline.scale)
  ).toISOString();
};

const isVisible = ({ timeline }: StageContext, rel: number) =>
  rel <= timeline.visibleUntil &&
  (timeline.cutAt == null || rel <= timeline.cutAt || rel >= FINISH_MS);

// ---------------------------------------------------------------------------
// Script content
// ---------------------------------------------------------------------------

type Ecosystem = "java" | "dotnet" | "node";

const ecosystemOf = (planId: EntityId): Ecosystem =>
  planId === "net-framework-to-net-8" || planId === "net-lift-and-shift"
    ? "dotnet"
    : planId === "node-js-runtime-modernization"
      ? "node"
      : "java";

const ECOSYSTEMS: Record<
  Ecosystem,
  {
    files: string[];
    build: string;
    edits: { oldText: string; newText: string }[];
    ok: string;
    error: string;
  }
> = {
  java: {
    files: [
      "src/main/java/com/example/coolstore/model/Product.java",
      "src/main/java/com/example/coolstore/service/OrderService.java",
      "src/main/java/com/example/coolstore/rest/CartEndpoint.java",
      "src/main/java/com/example/coolstore/persistence/InventoryRepository.java",
      "src/main/resources/application.properties",
      "pom.xml",
    ],
    build: "mvn -q -DskipTests package",
    edits: [
      {
        oldText: "import javax.persistence.Entity;",
        newText: "import jakarta.persistence.Entity;",
      },
      {
        oldText: "import javax.ejb.Stateless;",
        newText: "import jakarta.enterprise.context.ApplicationScoped;",
      },
      {
        oldText: '@Path("/cart")\n@Stateless',
        newText: '@Path("/cart")\n@ApplicationScoped',
      },
    ],
    ok: "[\u001b[1;36mINFO\u001b[m] \u001b[1;32mBUILD SUCCESS\u001b[m",
    error:
      "[\u001b[1;91mERROR\u001b[m] COMPILATION ERROR: OrderService.java:[12,8] package javax.ejb does not exist",
  },
  dotnet: {
    files: [
      "src/ReportRenderer/ReportRenderer.csproj",
      "src/ReportRenderer/Rendering/PdfExporter.cs",
      "src/Web/Startup.cs",
      "src/Web/Program.cs",
      "src/Web/appsettings.json",
      "Dockerfile",
    ],
    build: "dotnet build -c Release",
    edits: [
      {
        oldText: "<TargetFramework>net48</TargetFramework>",
        newText: "<TargetFramework>net8.0</TargetFramework>",
      },
      {
        oldText: "using System.Drawing;",
        newText: "using SkiaSharp;",
      },
    ],
    ok: "Build \u001b[32msucceeded\u001b[0m.",
    error:
      "\u001b[91merror\u001b[0m CS0246: The type or namespace name 'Bitmap' could not be found",
  },
  node: {
    files: [
      "package.json",
      "src/server.js",
      "src/routes/preview.js",
      "src/lib/image.js",
      ".nvmrc",
      "Dockerfile",
    ],
    build: "npm ci && npm test",
    edits: [
      { oldText: '"node": ">=14"', newText: '"node": ">=22"' },
      {
        oldText: "const canvas = require('canvas');",
        newText: "const sharp = require('sharp');",
      },
    ],
    ok: "\u001b[32m  42 passing\u001b[0m (3s)",
    error: "\u001b[91m  1 failing\u001b[0m: preview renders a thumbnail",
  },
};

type Level = "INFO" | "WARN" | "ERROR";

/**
 * zap's console encoder with colored capital levels (the harness logger).
 * The mock uses only colors that keep 4.5:1 contrast on a dark background
 * (cyan, yellow, green, bright red); zap itself prints INFO in blue.
 */
const LEVELS: Record<Level, string> = {
  INFO: "\u001b[36mINFO\u001b[0m",
  WARN: "\u001b[33mWARN\u001b[0m",
  ERROR: "\u001b[91mERROR\u001b[0m",
};

interface ScriptFrame {
  rel: number;
  method: "session/update" | typeof GOOSE_UPDATE_METHOD;
  update: Record<string, unknown>;
}

interface ScriptLog {
  rel: number;
  level: Level;
  text: string;
}

interface Script {
  frames: ScriptFrame[];
  log: ScriptLog[];
  /** Where the long build output goes, for the long-log stage. */
  buildOutputAt?: number;
}

interface ContextCurve {
  start: number;
  slope: number;
  cap: number;
  /** Compaction steps: occupancy drops to `to`, then grows by `slope`. */
  compactions: { step: number; to: number; slope: number }[];
}

const CURVES: Record<"normal" | "danger", ContextCurve> = {
  normal: {
    start: 0.07,
    slope: 0.055,
    cap: 0.9,
    compactions: [{ step: 16, to: 0.22, slope: 0.047 }],
  },
  danger: {
    start: 0.08,
    slope: 0.07,
    cap: 0.965,
    compactions: [
      { step: 11, to: 0.28, slope: 0.07 },
      { step: 20, to: 0.35, slope: 0.068 },
    ],
  },
};

/**
 * The curve of one agent run: the stage's, with its growth varied by up to
 * 10 % either way for the runs after the first of a start, so each
 * application's context reads differently (deterministic by name).
 */
const curveFor = (
  curve: ContextCurve,
  position: number,
  seed: string
): ContextCurve => {
  if (position === 0) return curve;
  const factor = 1 + (between(`${seed}:growth`, 0, 20) - 10) / 100;
  return {
    ...curve,
    slope: curve.slope * factor,
    compactions: curve.compactions.map((c) => ({
      ...c,
      slope: c.slope * factor,
    })),
  };
};

/** Context occupancy (fraction of the window) after each step. */
const occupancy = (curve: ContextCurve, seed: string): number[] => {
  const values: number[] = [];
  let value = curve.start;
  let slope = curve.slope;
  for (let step = 0; step < STEP_COUNT; step++) {
    const compaction = curve.compactions.find((c) => c.step === step);
    if (compaction != null) {
      value = compaction.to;
      slope = compaction.slope;
    } else if (step > 0) {
      value = Math.min(curve.cap, value + slope);
    }
    const jitter = ((hash(`${seed}:${step}`) % 1000) / 1000 - 0.5) * 0.008;
    values.push(Math.min(curve.cap, Math.max(0.02, value + jitter)));
  }
  return values;
};

const stepStart = (step: number) => FIRST_STEP_MS + step * STEP_MS;

/** A tool title in the ASCII log: its middle dot prints as a colon. */
const logTitle = (title: string) => title.replace(" · ", ": ");

/** Builds the stage's whole script (finish block only once the stage stopped). */
const buildScript = (ctx: StageContext): Script => {
  const { run, stage, gateway } = ctx;
  const eco = ECOSYSTEMS[ecosystemOf(run.plan.id)];
  const seed = ctx.name;
  const frames: ScriptFrame[] = [];
  const log: ScriptLog[] = [];
  let buildOutputAt: number | undefined;
  const acp = (rel: number, update: Record<string, unknown>) =>
    frames.push({ rel, method: "session/update", update });
  const gooseFrame = (rel: number, update: Record<string, unknown>) =>
    frames.push({ rel, method: GOOSE_UPDATE_METHOD, update });
  const info = (rel: number, text: string) =>
    log.push({ rel, level: "INFO", text });
  const warn = (rel: number, text: string) =>
    log.push({ rel, level: "WARN", text });

  const branch = run.targetBranch || "konveyor/migration";
  const applicationName =
    ctx.application != null
      ? (findApplication(ctx.application.id)?.name ?? ctx.application.name)
      : undefined;
  const repo =
    toResourceName(applicationName ?? "application") || "application";
  const { instructions } = stage;
  const skills = stagedSkills(run, stage).map(({ name }) =>
    toResourceName(name)
  );
  const addedSkills = (ctx.testRun?.addedSkills ?? []).map(({ name }) =>
    toResourceName(name)
  );
  const stageCount = run.stageRuns.length;
  const window = gateway.contextWindow;
  const curve = occupancy(
    curveFor(
      isStage(run, stage, DANGER_STAGE) ? CURVES.danger : CURVES.normal,
      run.position,
      seed
    ),
    seed
  );
  const compactionSteps = new Set(
    (isStage(run, stage, DANGER_STAGE)
      ? CURVES.danger
      : CURVES.normal
    ).compactions.map((c) => c.step)
  );

  let turns = 0;
  let toolCalls = 0;
  let pushes = 0;
  let inputTokens = 0;
  let outputTokens = 0;
  let cost = 0;
  let messageId = 0;

  const ladder = (
    prep: string,
    task: string,
    push: string,
    // The plan of a test run names a push only with a target branch.
    pushContent = ctx.testRun != null && !run.targetBranch
      ? "Report the results"
      : `Push the results to ${branch}`,
    pushMeta: Record<string, unknown> = {}
  ) => ({
    sessionUpdate: "plan",
    entries: [
      {
        content: `Prepare the workspace: clone ${repo} on ${branch}`,
        priority: "high",
        status: prep,
        _meta: { [PLAN_META_KEY]: { rung: "prep", repo, branch } },
      },
      {
        content:
          turns > 0
            ? `${stage.name} (${turns} of ${MAX_TURNS} turns)`
            : stage.name,
        priority: "high",
        status: task,
        _meta: {
          [PLAN_META_KEY]: {
            rung: "task",
            task: stage.instructions.slice(0, 120),
            stage: ctx.index + 1,
            stageCount,
            model: gateway.model.name,
            turnsUsed: turns,
            maxTurns: MAX_TURNS,
          },
        },
      },
      {
        content: pushContent,
        priority: "medium",
        status: push,
        _meta: { [PLAN_META_KEY]: { rung: "push", ...pushMeta } },
      },
    ],
  });

  const say = (
    rel: number,
    kind: "agent_message_chunk" | "agent_thought_chunk",
    text: string
  ) => {
    const id = `msg-${++messageId}`;
    const words = text.split(" ");
    const half = Math.ceil(words.length / 2);
    [words.slice(0, half).join(" ") + " ", words.slice(half).join(" ")]
      .filter((chunk) => chunk.trim() !== "")
      .forEach((chunk, i) =>
        acp(rel + i * 250, {
          sessionUpdate: kind,
          content: { type: "text", text: chunk },
          _meta: { goose: { messageId: id } },
        })
      );
  };

  /** A tool call as goose announces it: without its kind or a status. */
  const announce = (rel: number, toolCallId: string, title: string) => {
    const [toolName, argument] = title.split(" · ");
    acp(rel, {
      sessionUpdate: "tool_call",
      toolCallId,
      title,
      rawInput:
        toolName === "shell" ? { command: argument } : { path: argument },
      _meta: { goose: { toolCall: { toolName, extensionName: "developer" } } },
    });
    info(rel, `  tool: ${logTitle(title)}`);
  };

  /** The harness's own push, which it announces with its kind and a status. */
  const push = (rel: number, trigger: "auto-commit watcher" | "final") => {
    const toolCallId = `harness-push-${++pushes}`;
    const title = `git push to branch ${branch} (${trigger})`;
    acp(rel, {
      sessionUpdate: "tool_call",
      toolCallId,
      title,
      kind: "execute",
      status: "in_progress",
    });
    info(rel, `  ${title}`);
    acp(rel + 800, {
      sessionUpdate: "tool_call_update",
      toolCallId,
      status: "completed",
    });
  };

  const tool = (
    rel: number,
    title: string,
    status: "completed" | "failed",
    output?: string,
    diff?: { path: string; oldText: string; newText: string }
  ) => {
    const toolCallId = `toolu_${hash(`${seed}:${rel}`).toString(36)}`;
    turns += 1;
    toolCalls += 1;
    announce(rel, toolCallId, title);
    if (turns === 1 || turns % PLAN_STRIDE === 0) {
      acp(rel, ladder("completed", "in_progress", "pending"));
    }
    acp(rel + 900, {
      sessionUpdate: "tool_call_update",
      toolCallId,
      status,
      content: [
        ...(diff != null ? [{ type: "diff", ...diff }] : []),
        ...(output != null
          ? [{ type: "content", content: { type: "text", text: output } }]
          : []),
      ],
    });
    info(rel + 900, `  tool: ${status}`);
    return toolCallId;
  };

  const usage = (rel: number, step: number, compaction = false) => {
    const used = Math.round(window * curve[step]);
    const input = compaction
      ? Math.round(window * curve[Math.max(0, step - 1)])
      : used;
    const output = between(`${seed}:out:${step}`, 300, 1400);
    inputTokens += input;
    outputTokens += output;
    const price = gateway.price;
    const callCost =
      price != null
        ? (input * price[0] + output * price[1]) / 1_000_000
        : undefined;
    if (callCost != null) cost += callCost;
    gooseFrame(rel, {
      sessionUpdate: "message_usage",
      messageId: `msg-${messageId}`,
      usage: gateway.metered
        ? {
            inputTokens: input,
            outputTokens: output,
            totalTokens: input + output,
            ...(callCost != null
              ? {
                  cost: Number(callCost.toFixed(4)),
                  costSource: "estimated",
                }
              : {}),
            elapsedMs: between(`${seed}:ms:${step}`, 1800, 9000),
            isCompaction: compaction,
          }
        : { isCompaction: compaction },
    });
    info(
      rel,
      gateway.metered
        ? `  goose: provider request completed (input ${input} tokens, output ${output} tokens)`
        : "  goose: provider request completed (usage not reported)"
    );
    // goose reports each reading twice: its own update, then ACP's.
    gooseFrame(rel + 50, {
      sessionUpdate: "usage_update",
      used: gateway.metered ? used : 0,
      contextLimit: window,
      accumulatedInputTokens: gateway.metered ? inputTokens : 0,
      accumulatedOutputTokens: gateway.metered ? outputTokens : 0,
      ...(gateway.metered && price != null
        ? { accumulatedCost: Number(cost.toFixed(4)) }
        : {}),
    });
    acp(rel + 50, {
      sessionUpdate: "usage_update",
      used: gateway.metered ? used : 0,
      size: window,
      ...(gateway.metered && price != null
        ? { cost: { amount: Number(cost.toFixed(4)), currency: "USD" } }
        : {}),
    });
  };

  // Harness start-up (the skill-loader init container already ran).
  info(0, `max turns: ${MAX_TURNS}`);
  info(120, `cloning ${repo}...`);
  skills.forEach((skill, i) =>
    info(400 + i * 40, `discovered skill: ${skill}`)
  );
  info(
    700,
    "ask_user tool not mounted (opt in with spec.execution.askUser or HARNESS_HITL_ASK=on)"
  );
  info(900, `goose serve started on port 4001 (pid ${between(seed, 20, 90)})`);
  info(1100, "filesystem watcher started (quiet period: 2s)");
  info(1150, `  goose: proxy http://builder:${PROXY_PASSWORD}@proxy:3128`);
  acp(1200, ladder("in_progress", "pending", "pending"));
  if (ctx.approve) info(ACP_READY_AFTER_MS + 400, "tee: viewer attached");

  for (let step = 0; step < STEP_COUNT; step++) {
    const at = stepStart(step);
    const file = eco.files[step % eco.files.length];
    if (step === 0) {
      acp(at, ladder("completed", "in_progress", "pending"));
      say(
        at + 400,
        "agent_thought_chunk",
        `${ctx.testRun != null ? "The task" : "The stage"} asks me to ${instructions.charAt(0).toLowerCase()}${instructions.slice(1, 160)}${addedSkills.length > 0 ? ` This test run adds the skills ${addedSkills.join(", ")} to mine, so I follow them too.` : ""}`
      );
      usage(at + 1500, step);
      continue;
    }
    if (compactionSteps.has(step)) {
      usage(at, step, true);
      const notice =
        "Context compacted: the conversation was summarized to stay within the model's context window.";
      gooseFrame(at + 200, {
        sessionUpdate: "status_message",
        status: { type: "notice", message: notice },
      });
      warn(at + 200, `goose notice: ${notice}`);
      say(
        at + 1200,
        "agent_message_chunk",
        "Picking up from the summary: the remaining incidents are in the service and REST layers."
      );
      continue;
    }
    switch (step % 4) {
      case 1:
        say(
          at,
          "agent_message_chunk",
          `Next I will read \`${file}\` and update it for the target platform.`
        );
        tool(
          at + 800,
          `text_editor · ${file}`,
          "completed",
          `Read ${between(`${seed}:lines:${step}`, 40, 420)} lines.`
        );
        break;
      case 2: {
        const edit = eco.edits[step % eco.edits.length];
        tool(
          at + 300,
          `text_editor · ${file}`,
          "completed",
          "The file has been edited.",
          { path: file, ...edit }
        );
        // Tried whenever the files rest, whether or not there is a commit.
        if (ctx.testRun == null && run.targetBranch) {
          push(at + 3400, "auto-commit watcher");
        }
        break;
      }
      case 3: {
        const fails = step % 8 === 7;
        info(at + 200, `  goose: $ ${eco.build}`);
        if (buildOutputAt == null) buildOutputAt = at + 400;
        tool(
          at + 300,
          `shell · ${eco.build}`,
          fails ? "failed" : "completed",
          fails ? eco.error : eco.ok
        );
        info(at + 1300, `  goose: ${fails ? eco.error : eco.ok}`);
        if (fails) {
          say(
            at + 2200,
            "agent_message_chunk",
            "The build failed on a leftover import. Fixing it before moving on."
          );
        }
        break;
      }
      default:
        say(
          at,
          "agent_thought_chunk",
          `${toolCalls} tool calls so far. The remaining work is in ${eco.files[(step + 1) % eco.files.length]}.`
        );
        break;
    }
    usage(at + 3200, step);
  }

  if (ctx.testRun != null) {
    // A test run ends with its results. The mock pushes nothing for it, even
    // with a target branch.
    const at = FINISH_MS;
    if (ctx.phase === "Failed") {
      const output = ctx.output ?? TEST_RUN_FAILURE;
      say(at, "agent_message_chunk", `I could not finish the task. ${output}`);
      acp(at + 800, ladder("completed", "in_progress", "pending"));
      const notice = `Test run failed: ${output}`;
      gooseFrame(at + 900, {
        sessionUpdate: "status_message",
        status: { type: "notice", message: notice },
      });
      log.push({ rel: at + 900, level: "ERROR", text: notice });
    } else if (ctx.phase === "Succeeded") {
      const [changedA, changedB] = eco.files;
      say(
        at,
        "agent_message_chunk",
        [
          "*Test run finished:*",
          "",
          `- \`${eco.build}\`: build OK`,
          `- Changed \`${changedA}\` and \`${changedB}\``,
          ...(addedSkills.length > 0
            ? [`- Followed the added skills: ${addedSkills.join(", ")}`]
            : []),
          "",
          "The changes stay in the sandbox for review. Nothing is pushed.",
        ].join("\n")
      );
      acp(
        at + 800,
        ladder(
          "completed",
          "completed",
          "completed",
          "Results reported, nothing pushed"
        )
      );
      const notice = "Test run succeeded. Nothing was pushed.";
      gooseFrame(at + 900, {
        sessionUpdate: "status_message",
        status: { type: "notice", message: notice },
      });
      info(at + 900, "[ok] test run succeeded");
    }
  } else if (ctx.terminal || ctx.phase === "AwaitingApproval") {
    const at = FINISH_MS;
    if (ctx.phase === "Failed") {
      const output =
        ctx.output ?? "The stage failed before it could push its changes.";
      tool(at, `shell · ${eco.build}`, "failed", output);
      acp(at + 1200, ladder("completed", "in_progress", "pending"));
      const notice = `Stage failed: ${output}`;
      gooseFrame(at + 1300, {
        sessionUpdate: "status_message",
        status: { type: "notice", message: notice },
      });
      log.push({
        rel: at + 1300,
        level: "ERROR",
        text: `stage failed: ${output}`,
      });
    } else if (ctx.phase === "Canceled") {
      // Canceled (`runCancel`): the controller deleted the sandbox; the
      // agent's turn ends where it was, with nothing more pushed.
      const notice = "Stage canceled: the plan run was canceled.";
      gooseFrame(at, {
        sessionUpdate: "status_message",
        status: { type: "notice", message: notice },
      });
      info(at, "tee: session cancelled, sandbox deleted (spec.cancel)");
    } else if (ctx.phase === "AwaitingApproval") {
      say(
        at,
        "agent_message_chunk",
        "The proposal is ready. Waiting for approval before applying it."
      );
      info(
        at + 400,
        "tee: session/request_permission kperm-1 offered to 1 viewer(s)"
      );
    } else {
      // This application's own commits.
      const commits = stage.commits?.length ?? 0;
      // A last check before the push, then a closing summary in Markdown
      // (emphasis, a list, inline code). A stage with commits for this
      // application shows its changes (a tool output of several lines); one
      // without has a clean working tree (no output) and says nothing
      // changed, as its "0 commits" plan step does. Plain frames, not
      // `tool()`: they add no turn or usage.
      const [changedA, changedB] = eco.files;
      const hasChanges = commits > 0;
      const validateId = `toolu_${hash(`${seed}:validate`).toString(36)}`;
      const validateTitle = "shell · git status --short && git diff --stat";
      announce(at - 1300, validateId, validateTitle);
      acp(at - 900, {
        sessionUpdate: "tool_call_update",
        toolCallId: validateId,
        status: "completed",
        content: hasChanges
          ? [
              {
                type: "content",
                content: {
                  type: "text",
                  text: [
                    ` M ${changedA}`,
                    ` M ${changedB}`,
                    ` ${changedA} | 6 ++++--`,
                    ` ${changedB} | 4 ++--`,
                    " 2 files changed, 6 insertions(+), 4 deletions(-)",
                  ].join("\n"),
                },
              },
            ]
          : [],
      });
      info(at - 900, "  tool: completed");
      say(
        at - 600,
        "agent_message_chunk",
        (hasChanges
          ? [
              "*Final check passed:*",
              "",
              `- \`${eco.build}\`: build OK`,
              "- The working tree holds only the intended changes:",
              `  - \`${changedA}\` (modified)`,
              `  - \`${changedB}\` (modified)`,
            ]
          : [
              "*Final check passed:*",
              "",
              `- \`${eco.build}\`: build OK`,
              "- The working tree is clean: this stage changed no files, so there is nothing to commit.",
            ]
        ).join("\n")
      );
      say(
        at,
        "agent_message_chunk",
        `${stage.name} is done. Pushing the branch.`
      );
      push(at + 600, "final");
      acp(
        at + 1500,
        ladder(
          "completed",
          "completed",
          "completed",
          hasChanges
            ? `Pushed ${commits} commit${commits === 1 ? "" : "s"} to branch ${branch}`
            : `No changes to push to branch ${branch}`,
          { pushes: hasChanges ? 1 : 0, commits }
        )
      );
      const notice = `Stage succeeded: results pushed to ${branch}.`;
      gooseFrame(at + 1700, {
        sessionUpdate: "status_message",
        status: { type: "notice", message: notice },
      });
      info(
        at + 1700,
        "agent closing message: none (2 text chunks during the turn)"
      );
      info(at + 1800, `[ok] ${stage.name} succeeded`);
    }
  }

  frames.sort((a, b) => a.rel - b.rel);
  log.sort((a, b) => a.rel - b.rel);
  return { frames, log, buildOutputAt };
};

// ---------------------------------------------------------------------------
// Transcript
// ---------------------------------------------------------------------------

const hasGap = (ctx: StageContext) =>
  ctx.terminal &&
  isStage(ctx.run, ctx.stage, GAP_STAGE) &&
  !ctx.approve &&
  isVisible(ctx, stepStart(GAP_STEPS.from));

const recordingFor = (
  ctx: StageContext
): Pick<AgentRunTranscript, "status" | "skipReason"> => {
  if (ctx.approve) {
    return { status: "skipped", skipReason: RECORDING_SKIP_REASONS.approve };
  }
  // Waiting for approval, the agent has finished its turn: everything it did
  // is recorded. The pod still exists, so its log stays live.
  if (ctx.phase === "AwaitingApproval") return { status: "complete" };
  if (ctx.live) return { status: "recording" };
  return { status: hasGap(ctx) ? "incomplete" : "complete" };
};

/**
 * The recorded lines visible now: frames stamped with their time, the gap,
 * and the stage's own messages (the application's activity, including the
 * live progress messages) as agent messages at their timestamps.
 */
const recordedLines = (
  ctx: StageContext,
  script: Script
): RecordedTranscriptLine[] => {
  const gap = hasGap(ctx)
    ? { from: stepStart(GAP_STEPS.from), to: stepStart(GAP_STEPS.to) }
    : undefined;
  const inGap = (rel: number) => gap != null && rel >= gap.from && rel < gap.to;
  const frame = (update: Record<string, unknown>, method: string) => ({
    jsonrpc: "2.0",
    method,
    params: { sessionId: `${ctx.name}-session`, update },
  });
  const timed: { ms: number; line: RecordedTranscriptLine }[] = [];
  script.frames.forEach(({ rel, method, update }) => {
    if (!isVisible(ctx, rel) || inGap(rel)) return;
    const t = timeAt(ctx, rel);
    timed.push({
      ms: Date.parse(t),
      line: { t, frame: frame(update, method) },
    });
  });
  // A chunked agent message spans from its first chunk to its last; a stage
  // message stamped inside one goes after it, as one session would emit it.
  const spans = new Map<string, { first: number; last: number }>();
  script.frames.forEach(({ rel, update }) => {
    const goose = (update._meta as { goose?: { messageId?: string } })?.goose;
    if (goose?.messageId == null) return;
    const ms = Date.parse(timeAt(ctx, rel));
    const span = spans.get(goose.messageId);
    spans.set(goose.messageId, {
      first: span?.first ?? ms,
      last: Math.max(span?.last ?? ms, ms),
    });
  });
  const splitSpan = (ms: number) =>
    [...spans.values()].find(({ first, last }) => ms >= first && ms <= last);
  const own = ctx.stage.messages ?? [];
  const { cutAt } = ctx.timeline;
  // A stage that stopped before its script ran (the 4 s stages of a run
  // started in the mock) was read while it ran, and the recording only
  // grows (the hooks read it by line offset): it keeps the progress messages
  // the stage sent while it ran, and its final messages, which replace them
  // on the plan run, come after everything recorded then, at its end (just
  // before the closing frames).
  // Known mock limit: a stage watched while it ran that ends after its
  // script has played rescales its times to its real duration, so its lines
  // change after they were read. A real recording only grows.
  const end = cutAt == null ? undefined : ctx.timeline.start + cutAt - 1;
  const messages: { message: StageMessage; at?: number }[] =
    end == null || own.length === 0
      ? own.map((message) => ({ message }))
      : [
          ...execution
            .progressMessages(
              ctx.stage.name,
              (cutAt ?? 0) - 1,
              ctx.timeline.start
            )
            .map((message) => ({ message })),
          ...own.map((message) => ({ message, at: end })),
        ];
  messages.forEach(({ message, at }, i) => {
    const stamped = at ?? Date.parse(message.timestamp);
    const span = at == null ? splitSpan(stamped) : undefined;
    const ms = span == null ? stamped : span.last + 1;
    const rel = (ms - ctx.timeline.start) / ctx.timeline.scale;
    // Moved past a message still arriving: it shows once that message ends.
    if (
      Number.isNaN(ms) ||
      inGap(rel) ||
      (span != null && !isVisible(ctx, rel))
    )
      return;
    timed.push({
      ms,
      line: {
        t: new Date(ms).toISOString(),
        frame: frame(
          {
            sessionUpdate:
              message.role === "user"
                ? "user_message_chunk"
                : "agent_message_chunk",
            content: { type: "text", text: message.content },
            _meta: {
              goose: {
                messageId: `stage-message-${i}`,
                ...(message.role === "user" ? { steer: true } : {}),
              },
            },
          },
          "session/update"
        ),
      },
    });
  });
  if (gap != null && isVisible(ctx, gap.from)) {
    const from = timeAt(ctx, gap.from);
    timed.push({
      ms: Date.parse(from),
      line: { gap: { from, to: timeAt(ctx, gap.to) } },
    });
  }
  // Stable sort: equal times keep script order.
  return timed
    .map((entry, order) => ({ ...entry, order }))
    .sort((a, b) => a.ms - b.ms || a.order - b.order)
    .map(({ line }) => line);
};

/** Usage as the run reports it: every visible frame (the live ACP stream). */
const visibleUsage = (ctx: StageContext, script: Script) =>
  foldTranscript(
    script.frames
      .filter(({ rel }) => isVisible(ctx, rel))
      .map(({ rel, method, update }) => ({
        t: timeAt(ctx, rel),
        frame: { jsonrpc: "2.0", method, params: { update } },
      }))
  );

// ---------------------------------------------------------------------------
// The AgentRun resource
// ---------------------------------------------------------------------------

const condition = (
  type: string,
  status: Crd.Condition["status"],
  reason: string,
  message: string,
  lastTransitionTime: string
): Crd.Condition => ({
  type,
  status,
  reason,
  message,
  lastTransitionTime,
  observedGeneration: 1,
});

/** Where the controller's `Verified` message says the evidence is. */
const EVIDENCE_POINTER =
  "status.terminationData.verification.commands records each command and its exit code";

/** A full commit id, the same for the same seed. */
const commitId = (seed: string) =>
  [0, 1, 2, 3, 4]
    .map((part) => hash(`${seed}:${part}`).toString(16).padStart(8, "0"))
    .join("");

/**
 * What the harness records after its final push (`push.go`), which a run
 * that failed makes too: this application's own commits, or none. A run
 * without a branch pushes nothing and records nothing.
 */
const pushOf = ({
  name,
  run,
  stage,
}: StageContext): Crd.HarnessPush | undefined => {
  const branch = run.targetBranch;
  if (!branch) return undefined;
  const commits = stage.commits?.length ?? 0;
  const base = commitId(`${name}:base`);
  return commits > 0
    ? {
        status: "pushed",
        branch,
        base,
        commit: commitId(`${name}:commit`),
        commits,
      }
    : { status: "noChanges", branch, base, commits };
};

/**
 * The verdict the controller sets on an AgentRun once its agent container
 * exited (`Verified`), and the harness's record it reads. The harness runs
 * the plan's build and test again only after a turn that claims success:
 * a run that succeeded passed them on the commit it pushed, and one that
 * failed measured nothing.
 */
const verificationOf = (
  ctx: StageContext,
  at: string
): { condition: Crd.Condition; record: Crd.HarnessVerification } => {
  if (ctx.phase === "Succeeded") {
    const commit = commitId(`${ctx.name}:commit`);
    return {
      condition: condition(
        VERIFIED_CONDITION,
        "True",
        VERIFICATION_REASONS.passed,
        `Every verification command in the run's plan ran and exited 0 on commit ${commit.slice(0, 12)}. ${EVIDENCE_POINTER}`,
        at
      ),
      record: {
        status: "passed",
        commit,
        commands: [
          {
            label: "Build",
            command: "mvn -q -DskipTests package",
            status: "passed",
            exitCode: 0,
            seconds: 41,
          },
          {
            label: "Test",
            command: "mvn -q verify",
            status: "passed",
            exitCode: 0,
            seconds: 96,
          },
        ],
      },
    };
  }
  // The harness's reason for `notRun`.
  const reason =
    "stage outcome failed, the harness verifies a turn that claims success";
  return {
    condition: condition(
      VERIFIED_CONDITION,
      "False",
      VERIFICATION_REASONS.notRun,
      `No verification command ran, so the pushed tree is unverified: ${reason}. ${EVIDENCE_POINTER}`,
      at
    ),
    record: { status: "notRun", reason },
  };
};

/**
 * The proposed typed `status.usage` (`RunUsage`): the usage folded from what
 * the run recorded so far, as the controller would keep it current, with the
 * model id of its Gateway. Served only with the proposed contract
 * (`crd/execution-codec.ts` drops it otherwise).
 */
const typedUsage = (ctx: StageContext, usage: AgentRunUsage): RunUsage => {
  const typed: RunUsage = {
    inputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
    peakContextUsed: usage.peakContextUsed,
    compactions: usage.compactions,
    contextUsed: usage.contextUsed,
    contextSize: usage.contextSize,
    turnsUsed: usage.turnsUsed,
    cost: usage.cost != null ? String(usage.cost) : undefined,
    currency: usage.currency,
    model: ctx.gateway.resource.spec.model.name,
  };
  return Object.fromEntries(
    Object.entries(typed).filter(([, value]) => value !== undefined)
  );
};

const agentRunResource = (
  ctx: StageContext,
  script: Script
): ProposedAgentRun => {
  const { run, stage, gateway } = ctx;
  const startTime = stage.startedAt ?? run.startedAt ?? run.createdAt;
  const startMs = Date.parse(startTime);
  const applicationId = ctx.application?.id;
  // Its AgentWorkflowRun; a test run has none.
  const workflowRun = ctx.testRun == null ? run.name : undefined;
  const folded = visibleUsage(ctx, script).usage;
  const usage = ctx.terminal ? folded : undefined;
  const ready = timeAt(ctx, ACP_READY_AFTER_MS);
  const acpReady = ctx.terminal
    ? condition(
        ACP_READY_CONDITION,
        "False",
        "Finished",
        "The run has finished; its ACP endpoint is closed.",
        ctx.completedAt ?? startTime
      )
    : isVisible(ctx, ACP_READY_AFTER_MS)
      ? condition(
          ACP_READY_CONDITION,
          "True",
          "Listening",
          "The agent accepts ACP connections on port 4000.",
          ready
        )
      : condition(
          ACP_READY_CONDITION,
          "False",
          "NotListening",
          "Waiting for the sandbox to pass its readiness probe.",
          startTime
        );
  const succeeded =
    ctx.phase === "Succeeded"
      ? condition(
          "Succeeded",
          "True",
          "Succeeded",
          "The agent completed its work.",
          ctx.completedAt ?? startTime
        )
      : ctx.phase === "Failed"
        ? condition(
            "Succeeded",
            "False",
            "Failed",
            ctx.output ?? "The agent failed.",
            ctx.completedAt ?? startTime
          )
        : ctx.phase === "Canceled"
          ? condition(
              "Succeeded",
              "False",
              "Cancelled",
              "The run was canceled.",
              ctx.completedAt ?? startTime
            )
          : condition(
              "Succeeded",
              "Unknown",
              "Running",
              "The agent is running.",
              startTime
            );
  const completionTime = ctx.terminal ? ctx.completedAt : undefined;
  // A canceled agent run's sandbox was deleted before the harness reported:
  // no verdict and no termination data.
  const reported = ctx.terminal && ctx.phase !== "Canceled";
  const verified = reported
    ? verificationOf(ctx, ctx.completedAt ?? startTime)
    : undefined;
  const push = reported ? pushOf(ctx) : undefined;
  return {
    apiVersion: "konveyor.io/v1alpha1",
    kind: "AgentRun",
    metadata: {
      name: ctx.name,
      namespace: NAMESPACE,
      uid: fakeUid(ctx.name),
      resourceVersion: String(between(`${ctx.name}:rv`, 10_000, 99_999)),
      generation: 1,
      creationTimestamp: execution.hubTimestamp(startMs - SANDBOX_STARTUP_MS),
      labels: {
        // The controller copies every label of its workflow run (the
        // start's included) to each stage AgentRun, then sets its own.
        ...(workflowRun != null
          ? execution.workflowRunInputsOf(workflowRun).labels
          : {}),
        ...(run.startLabel != null ? { [START_LABEL]: run.startLabel } : {}),
        [MANAGED_BY_LABEL]: "agentic-controller",
        // A test run is started directly, not by a workflow run.
        ...(workflowRun != null
          ? {
              "konveyor.io/agentworkflowrun": workflowRun,
              "konveyor.io/stage": toResourceName(stage.name),
            }
          : {}),
        ...(applicationId != null
          ? { [APPLICATION_LABEL]: String(applicationId) }
          : {}),
      },
    },
    spec: {
      agentRef: toResourceName(stage.agent.name),
      instructions: stage.instructions,
      gateway: gateway.resource.metadata.name,
      execution: {
        mode: ctx.approve ? "approve" : "auto",
        maxTurns: MAX_TURNS,
      },
      env: [
        {
          name: RUN_ENV.HUB_BASE_URL,
          value: HUB_URL,
        },
        ...(applicationId != null
          ? [{ name: RUN_ENV.APP_ID, value: String(applicationId) }]
          : []),
        // A test run without a branch pushes nothing (`agentTestRunNoPush`).
        ...(run.targetBranch
          ? [{ name: RUN_ENV.TARGET_BRANCH, value: run.targetBranch }]
          : ctx.testRun != null
            ? [NO_PUSH_ENV]
            : []),
      ],
      // The controller sets it on the stage it stops (`runCancel`).
      ...(ctx.phase === "Canceled" ? { cancel: true } : {}),
    },
    status: {
      phase: ctx.terminal ? toPhase(ctx.phase) : "Running",
      observedGeneration: 1,
      sandboxName: ctx.name,
      startTime,
      ...(completionTime != null
        ? {
            completionTime,
            duration: Math.round((Date.parse(completionTime) - startMs) / 1000),
          }
        : {}),
      secretKeyRef: { name: `${ctx.name}-acp` },
      conditions: [
        succeeded,
        acpReady,
        ...(verified != null ? [verified.condition] : []),
      ],
      usage: typedUsage(ctx, folded),
      skills: toAgentRunSkills(
        run.skills?.stages.find(({ stageId }) => stageId === stage.stageId)
          ?.skills ?? []
      ),
      ...(reported
        ? {
            terminationData: {
              exitCode: ctx.phase === "Succeeded" ? 0 : 1,
              outcome: ctx.phase === "Succeeded" ? "succeeded" : "failed",
              // The stage output the plan run shows is this field.
              stopReason:
                ctx.output ??
                (ctx.phase === "Succeeded" ? "end_turn" : "stage failed"),
              // What the harness writes: no tokens, and no cost, as when
              // goose has no price for the model.
              usage: {
                ...(usage?.turnsUsed != null
                  ? { turnsUsed: usage.turnsUsed }
                  : {}),
                ...(usage?.contextUsed != null
                  ? { contextUsed: usage.contextUsed }
                  : {}),
                contextSize: gateway.contextWindow,
              },
              ...(verified != null ? { verification: verified.record } : {}),
              ...(push != null ? { push } : {}),
            },
          }
        : {}),
    },
  };
};

// ---------------------------------------------------------------------------
// Logs
// ---------------------------------------------------------------------------

const MAVEN_ARTIFACTS = [
  "io/quarkus/quarkus-core/3.15.1/quarkus-core-3.15.1",
  "io/quarkus/quarkus-arc/3.15.1/quarkus-arc-3.15.1",
  "io/quarkus/quarkus-hibernate-orm/3.15.1/quarkus-hibernate-orm-3.15.1",
  "jakarta/persistence/jakarta.persistence-api/3.1.0/jakarta.persistence-api-3.1.0",
  "jakarta/enterprise/jakarta.enterprise.cdi-api/4.1.0/jakarta.enterprise.cdi-api-4.1.0",
  "org/hibernate/orm/hibernate-core/6.6.1.Final/hibernate-core-6.6.1.Final",
  "io/smallrye/reactive/mutiny/2.6.2/mutiny-2.6.2",
  "org/jboss/logging/jboss-logging/3.6.1.Final/jboss-logging-3.6.1.Final",
];

/** One line of verbose build output (deterministic by index). */
const buildOutputLine = (i: number): string => {
  const artifact = MAVEN_ARTIFACTS[i % MAVEN_ARTIFACTS.length];
  switch (i % 5) {
    case 0:
      return `  goose: [\u001b[1;36mINFO\u001b[m] Downloading from central: https://repo.maven.apache.org/maven2/${artifact}.pom`;
    case 1:
      return `  goose: [\u001b[1;36mINFO\u001b[m] Downloaded from central: https://repo.maven.apache.org/maven2/${artifact}.jar (${(i % 900) + 12} kB at ${(i % 400) + 180} kB/s)`;
    case 2:
      return `  goose: [\u001b[1;33mWARNING\u001b[m] /workspace/src/main/java/com/example/coolstore/generated/Model${i % 997}.java:[${(i % 300) + 1},${(i % 40) + 1}] [deprecation] getId() in BaseEntity has been deprecated`;
    case 3:
      return `  goose: [\u001b[1;36mINFO\u001b[m] Compiling module ${Math.floor(i / 5) % 64} of 64: ${(i % 2000) + 1} source files with javac [debug release 17]`;
    default:
      return `  goose: [\u001b[1;36mINFO\u001b[m] Processing annotation ${i}: io.quarkus.arc.processor.BeanProcessor`;
  }
};

const logLine = (ctx: StageContext, { rel, level, text }: ScriptLog) =>
  `${timeAt(ctx, rel)}\t${LEVELS[level]}\t${text}`;

const LONG_LOG_CACHE = new Map<string, string>();
const LONG_LOG_CACHE_SIZE = 4;

const agentLogText = (ctx: StageContext, script: Script): string => {
  const long =
    ctx.terminal &&
    isStage(ctx.run, ctx.stage, LONG_LOG_STAGE) &&
    script.buildOutputAt != null &&
    isVisible(ctx, script.buildOutputAt);
  const key = `${ctx.name}|${ctx.phase}|${ctx.timeline.start}|${ctx.timeline.scale}`;
  if (long) {
    const cached = LONG_LOG_CACHE.get(key);
    if (cached != null) return cached;
  }
  const lines: string[] = [];
  const at = script.buildOutputAt ?? 0;
  let spilled = !long;
  script.log.forEach((entry) => {
    if (!isVisible(ctx, entry.rel)) return;
    if (!spilled && entry.rel > at) {
      // The long build output goes right after the first build command.
      spilled = true;
      for (let i = 0; i < LONG_LOG_LINES; i++) {
        lines.push(
          logLine(ctx, {
            rel: at + (i * 800) / LONG_LOG_LINES,
            level: "INFO",
            text: buildOutputLine(i),
          })
        );
      }
    }
    lines.push(logLine(ctx, entry));
  });
  const text = lines.length > 0 ? `${lines.join("\n")}\n` : "";
  if (long) {
    if (LONG_LOG_CACHE.size >= LONG_LOG_CACHE_SIZE) LONG_LOG_CACHE.clear();
    LONG_LOG_CACHE.set(key, text);
  }
  return text;
};

/** The init container's log: plain lines (the loader writes to stderr, no timestamps). */
const skillLoaderLogText = (ctx: StageContext): string => {
  const skills = stagedSkills(ctx.run, ctx.stage).map(
    ({ name, loadPolicy }) => ({
      name: toResourceName(name),
      type: loadPolicy,
    })
  );
  if (skills.length === 0) {
    return "sources: 0 declared under /opt/skills-src, destination: /opt/skills\nno skills staged, the agent will run without any\n";
  }
  const sources = [
    "quay.io/konveyor/skills:java-migration",
    "https://github.com/konveyor/skills",
    "inline",
  ];
  const rules = skills.filter((skill) => skill.type === "rule");
  return [
    `sources: ${skills.length} declared under /opt/skills-src, destination: /opt/skills`,
    ...skills.map(
      (skill) =>
        `${skill.name} (${skill.type}) from ${skill.type === "rule" ? "inline" : pick(sources.slice(0, 2), skill.name)}`
    ),
    ...(rules.length > 0
      ? [`always-loaded rules: [${rules.map((rule) => rule.name).join(" ")}]`]
      : []),
    `${skills.length} skill(s) valid`,
    "",
  ].join("\n");
};

// ---------------------------------------------------------------------------
// API
// ---------------------------------------------------------------------------

/** The AgentRun CR of a stage agent run or a test run, by name. */
export const getAgentRunResource = (name: string): ProposedAgentRun => {
  const ctx = findAgentRun(name);
  return agentRunResource(ctx, buildScript(ctx));
};

/** Every stage AgentRun CR: run order, then stage order. */
export const listStageAgentRunResources = (): ProposedAgentRun[] => {
  const now = Date.now();
  return execution
    .listRunsWithMessages()
    .flatMap((run) =>
      startedStages(run, now).map((ctx) =>
        agentRunResource(ctx, buildScript(ctx))
      )
    );
};

/** The stage AgentRun names of a run, by stage id: a stage that has not started has none. */
export const stageAgentRunNamesOf = (
  run: MockPlanRun
): Map<EntityId, string> => {
  const names = agentRunNames(run);
  return new Map(
    run.stageRuns.flatMap((stage, index) =>
      isStarted(stage) ? [[stage.stageId, names[index]] as const] : []
    )
  );
};

/** A recorded transcript read, as the proposed route serves it. */
export interface RecordedTranscriptReply {
  /** 404 before the recorder has created the run's directory, else 200. */
  httpStatus: 200 | 404;
  /** `X-Transcript-Status`. */
  status: AgentRunRecordingStatus;
  /** `X-Transcript-Skip-Reason`. */
  skipReason?: string;
  /** The NDJSON body: the recorded lines from the offset on, each ended by a newline. */
  ndjson: string;
}

/**
 * GET /hub/agentic/agentruns/:name/transcript?offset=. The recorded lines (`{t, frame}`
 * and gap lines) from line `offset` on, as NDJSON, with the recording status
 * in headers. An offset at or past the end answers no lines, a malformed one
 * a 400. A running stage answers 404 (`none`) until its sandbox is ready
 * (`ACP_READY_AFTER_MS`), as before a recorder has created the run's
 * directory; a skipped run is decided before the run starts.
 */
export const getAgentRunTranscript = (
  name: string,
  offsetParam: string | null = null
): RecordedTranscriptReply => {
  const ctx = findAgentRun(name);
  const offset =
    offsetParam == null || offsetParam === "" ? 0 : Number(offsetParam);
  if (!Number.isInteger(offset) || offset < 0) {
    throw badRequest("offset must be a non-negative integer.");
  }
  const recording = recordingFor(ctx);
  if (recording.status === "skipped") {
    return { httpStatus: 200, ...recording, ndjson: "" };
  }
  if (ctx.live && !isVisible(ctx, ACP_READY_AFTER_MS)) {
    return { httpStatus: 404, status: "none", ndjson: "" };
  }
  const ndjson = recordedLines(ctx, buildScript(ctx))
    .slice(offset)
    .map((line) => `${JSON.stringify(line)}\n`)
    .join("");
  return { httpStatus: 200, ...recording, ndjson };
};

/**
 * What the live session of agent run `name` sends a page (`live-session.ts`):
 * on attach the harness's latest plan, its only replay while a stage runs,
 * then each frame since `after`, the `until` of the call before.
 */
export const getSessionFrames = (name: string, after?: number) => {
  const ctx = findAgentRun(name);
  const visible = buildScript(ctx).frames.filter(({ rel }) =>
    isVisible(ctx, rel)
  );
  const sent =
    after == null
      ? visible
          .filter(({ update }) => update.sessionUpdate === "plan")
          .slice(-1)
      : visible.filter(({ rel }) => rel > after);
  return {
    frames: sent.map(({ method, update }) => ({
      jsonrpc: "2.0",
      method,
      params: { sessionId: name, update },
    })),
    until: ctx.timeline.visibleUntil,
    hasEnded: ctx.terminal,
  };
};

/** One container's log read, as the proposed route serves it (`agentRunLogs`). */
export interface AgentRunLogReply {
  /** `X-Log-Source`: live from the pod, saved when no pod has it. */
  source: AgentRunLogSource;
  /** `X-Log-Lines`: the lines of the log up to the end of `bytes`. */
  lines: number;
  /** The log's UTF-8 bytes from the offset on (it may start mid-character). */
  bytes: Uint8Array;
}

/** The place in `text` after its first `count` lines, its end when shorter. */
const afterLine = (text: string, count: number) => {
  let index = 0;
  for (let line = 0; line < count; line++) {
    const newline = text.indexOf("\n", index);
    if (newline === -1) return text.length;
    index = newline + 1;
  }
  return index;
};

/**
 * One container's log (`container`, the agent's when absent) from byte
 * `offset` on, or after its first `line` lines. An offset or a line at or
 * past the end answers no bytes, a malformed one is a 400, an unknown
 * container and a container that has written nothing yet are a 404.
 */
export const getAgentRunLog = (
  name: string,
  container: string | null,
  offsetParam: string | null,
  lineParam: string | null = null
): AgentRunLogReply => {
  const ctx = findAgentRun(name);
  const selected = container == null || container === "" ? "agent" : container;
  if (!(AGENT_RUN_CONTAINERS as readonly string[]).includes(selected)) {
    throw notFound(`Container "${selected}" not found in agent run "${name}".`);
  }
  const offset =
    offsetParam == null || offsetParam === "" ? 0 : Number(offsetParam);
  if (!Number.isInteger(offset) || offset < 0) {
    throw badRequest("offset must be a non-negative integer.");
  }
  const line = lineParam == null || lineParam === "" ? 0 : Number(lineParam);
  if (!Number.isInteger(line) || line < 0) {
    throw badRequest("line must be a non-negative integer.");
  }
  const written =
    selected === "agent"
      ? agentLogText(ctx, buildScript(ctx))
      : skillLoaderLogText(ctx);
  const text = ctx.live
    ? written
    : written.replace(PROXY_PASSWORD, "[redacted]");
  if (text === "") {
    throw notFound(
      `Container "${selected}" of agent run "${name}" has written nothing yet.`
    );
  }
  const bytes = new TextEncoder().encode(text.slice(afterLine(text, line)));
  return {
    source: ctx.live ? "live" : "saved",
    lines: text.split("\n").length - 1,
    bytes: bytes.subarray(Math.min(offset, bytes.length)),
  };
};
