/**
 * Contract types + helpers for the konveyor.io/v1alpha1 agent surface.
 *
 * Source of truth: github.com/konveyor/agentic-controller api/v1alpha1/*.go
 * at 38046470, the version tackle2-hub decodes with (its go.mod at 51cc9cf4).
 * Browser-safe: no node builtins, no kube client.
 */
import type { ProposedRunPhase } from "./proposed";

// ---------------------------------------------------------------- k8s meta

export interface ObjectMeta {
  name?: string;
  generateName?: string;
  namespace?: string;
  labels?: Record<string, string>;
  annotations?: Record<string, string>;
  uid?: string;
  resourceVersion?: string;
  /** Incremented by the API server on every spec change. */
  generation?: number;
  creationTimestamp?: string;
  /** Who wrote which fields, and when (server-side apply bookkeeping). */
  managedFields?: ManagedFieldsEntry[];
}

export interface ManagedFieldsEntry {
  manager?: string;
  operation?: "Apply" | "Update";
  time?: string;
  /** "status" for a status update; absent for the main resource. */
  subresource?: string;
}

export interface Condition {
  type: string;
  status: "True" | "False" | "Unknown";
  reason?: string;
  message?: string;
  lastTransitionTime?: string;
  observedGeneration?: number;
}

// ---------------------------------------------------------------- env types

export interface EnvVar {
  name: string;
  value?: string;
  valueFrom?: unknown;
}

export interface EnvFromSource {
  configMapRef?: { name: string; optional?: boolean };
  secretRef?: { name: string; optional?: boolean };
  prefix?: string;
}

// ---------------------------------------------------------------- AgentRun

/** The phase of an AgentRun, of a workflow run and of each of its stages. */
export type AgentRunPhase = "Pending" | "Running" | "Succeeded" | "Failed";

export interface AgentRunParam {
  name: string;
  value: string;
}

export type ExecutionMode = "auto" | "approve";

export interface ExecutionLimits {
  maxTurns?: number;
  maxCost?: string;
}

export interface ExecutionSpec extends ExecutionLimits {
  mode?: ExecutionMode;
  /**
   * Gives the agent the ask_user tool: it may stop mid-turn and put a
   * question to the viewers attached to the run (agentic-controller ADR
   * 0017, #242). An unanswered question fails the run, so this is off by
   * default and should be set only for a run somebody will be watching.
   */
  askUser?: boolean;
}

export interface GitConfig {
  userName: string;
  userEmail: string;
}

/**
 * A file from a Secret or a ConfigMap mounted into the agent container.
 * Exactly one of `secretName` and `configMapName` is set.
 */
export interface FileMount {
  secretName?: string;
  configMapName?: string;
  mountPath: string;
  subPath?: string;
  items?: { key: string; path: string; mode?: number }[];
}

export interface AgentRunSpec {
  agentRef: string;
  params?: AgentRunParam[];
  instructions?: string;
  /**
   * Name of a Gateway. The Agent's gateways list is a presence-gated
   * constraint (agentic-controller#215): when it names gateways this must
   * be one of them; when it is empty any Gateway is accepted. Optional only
   * when the Agent declares exactly one (the controller defaults to it);
   * required when it declares none or several (validation fails fast).
   */
  gateway?: string;
  /** Resolved supervision mode and optional budget overrides. */
  execution?: ExecutionSpec;
  /** Workflow parameter values, rendered under params.json.workflow. */
  workflowParams?: Record<string, unknown>;
  gitConfig?: GitConfig;
  env?: EnvVar[];
  envFrom?: EnvFromSource[];
  fileMounts?: FileMount[];
  /** Seconds a finished run is kept before the controller deletes it. */
  ttlSecondsAfterFinished?: number;
  /** Seconds the run's pod may take to start before the run fails. */
  startupDeadlineSeconds?: number;
}

/**
 * AgentRun condition reporting whether the agent's ACP endpoint accepts
 * connections (agentic-controller#160): True/Listening once the sandbox
 * pod passes its tcpSocket:4000 readiness probe, False/NotListening until
 * then, False/Finished once the run ends. The console dials on this and
 * on nothing else: a run whose controller never reports it is never
 * dialed (phase=Running predates the agent listening).
 */
export const ACP_READY_CONDITION = "ACPReady";

/** AgentRun terminal outcome condition: True once the run succeeded. */
export const SUCCEEDED_CONDITION = "Succeeded";

/**
 * AgentRun condition on whether the tree the run pushed passed the plan's
 * verification commands, re-run by the harness (agentic-controller#300).
 */
export const VERIFIED_CONDITION = "Verified";

/**
 * The condition that says whether a resource is ready. On an AgentWorkflowRun
 * it also gives the reason why the run waits or failed.
 */
export const READY_CONDITION = "Ready";

/** Reasons of the AgentRun `Succeeded` condition. */
export const AGENT_RUN_REASONS = {
  succeeded: "Succeeded",
  failed: "Failed",
  limitReached: "LimitReached",
  refused: "Refused",
  running: "Running",
  startupDeadlineExceeded: "StartupDeadlineExceeded",
} as const;

/** Reasons of the AgentRun `Verified` condition. */
export const VERIFICATION_REASONS = {
  passed: "VerificationPassed",
  failed: "VerificationFailed",
  incomplete: "VerificationIncomplete",
  notRun: "VerificationNotRun",
  notReported: "VerificationNotReported",
} as const;

/**
 * Reasons of the AgentWorkflowRun `Ready` condition that are not progress:
 * why the run failed, or why it is held.
 */
export const WORKFLOW_RUN_REASONS = {
  workflowNotFound: "WorkflowNotFound",
  workflowNotReady: "WorkflowNotReady",
  invalidParams: "InvalidParams",
  agentRunCreationFailed: "AgentRunCreationFailed",
  agentRunDeleted: "AgentRunDeleted",
  stageFailed: "StageFailed",
} as const;

/** Reasons of the AgentWorkflow `Ready` condition. */
export const WORKFLOW_READY_REASONS = {
  allAgentsReady: "AllAgentsReady",
  agentsNotReady: "AgentsNotReady",
} as const;

/** One verification command the harness re-ran, and what came of it. */
export interface HarnessVerificationStep {
  /** The plan's own label: Build, Test, Blackbox. */
  label: string;
  command?: string;
  status: string;
  /** Absent when the command did not run; 0 is a pass. */
  exitCode?: number;
  seconds?: number;
  reason?: string;
  /** A short tail of the output, only for a command that did not pass. */
  output?: string;
}

/** What the harness measured itself (agentic-controller#300). */
export interface HarnessVerification {
  status: string;
  reason?: string;
  /** The commit the result describes: the tip of the pushed branch. */
  commit?: string;
  commands?: HarnessVerificationStep[];
}

/**
 * What the run left on the branch it pushes to, recorded after the harness's
 * final push (agentic-controller#349). Absent means unknown, never "nothing
 * was pushed": the run ended before that push, or the harness predates it.
 */
export interface HarnessPush {
  /** "pushed" | "noChanges" | "failed"; only "pushed" says commits are on the remote. */
  status: string;
  /** The push error, or what the remote holds that the branch does not account for. */
  reason?: string;
  branch?: string;
  /** The commit the run started from. */
  base?: string;
  /** The branch tip on the remote after the final push; only with "pushed". */
  commit?: string;
  /** How many commits the run added; absent when not counted, 0 is measured. */
  commits?: number;
}

/**
 * What the Konveyor migration harness writes to /dev/termination-log
 * (agentic-controller harness/cmd/migration-harness/outcome.go). The
 * controller copies the agent container's termination message verbatim to
 * `AgentRunStatus.terminationData` when it is a JSON object and never
 * interprets it (ADR 0011/0018). Another harness may write a different
 * object, so every field is optional and worth type-checking before use.
 */
export interface HarnessTerminationData {
  exitCode?: number;
  /** "succeeded" | "failed" | "limitReached" | "refused" */
  outcome?: string;
  /** "maxTurns" | "maxCost" */
  limitReached?: string;
  /**
   * The status word of the stage's handoff section, when it wrote one
   * (agentic-controller#241); `outcome` says whether the harness acted on it.
   */
  handoffStatus?: string;
  /**
   * The only free-text field: the ACP stop reason ("end_turn", …), or why
   * the stage failed ("final push: …").
   */
  stopReason?: string;
  usage?: {
    turnsUsed?: number;
    contextUsed?: number;
    contextSize?: number;
    cost?: number;
  };
  /** Set when automatic Maven proxy conversion was skipped. */
  mavenProxyWarning?: string;
  verification?: HarnessVerification;
  push?: HarnessPush;
}

export interface AgentRunStatus {
  phase?: AgentRunPhase;
  observedGeneration?: number;
  sandboxName?: string;
  startTime?: string;
  completionTime?: string;
  duration?: number;
  secretKeyRef?: { name: string };
  conditions?: Condition[];
  terminationData?: HarnessTerminationData;
}

export interface AgentRun {
  apiVersion?: string;
  kind?: string;
  metadata: ObjectMeta;
  spec: AgentRunSpec;
  status?: AgentRunStatus;
}

// ------------------------------------------------------------------- Agent

export type AgentParamType = "string" | "number" | "boolean";

export interface AgentParam {
  name: string;
  type?: AgentParamType;
  description?: string;
  default?: string;
  required?: boolean;
}

export interface AgentResourceSpec {
  image: string;
  prompt?: string;
  params?: AgentParam[];
  gitConfig?: GitConfig;
  /** Default budget limits. Mode is selected per invocation. */
  execution?: ExecutionLimits;
  /**
   * Presence-gated: a non-empty list restricts runs to these; an empty or
   * omitted list constrains nothing and the Agent is still Ready, with the
   * GatewayConfigured condition False/NoGatewaysDeclared so the UI can say
   * a run must name its own gateway (agentic-controller#215).
   */
  gateways?: { ref: string }[];
  skillCards?: { ref: string }[];
  skillCollections?: { ref: string }[];
}

export interface AgentResource {
  apiVersion?: string;
  kind?: string;
  metadata: ObjectMeta;
  spec: AgentResourceSpec;
  status?: { observedGeneration?: number; conditions?: Condition[] };
}

// ------------------------------------------------- platform-resolved params

/**
 * Label marking an agent as Konveyor-managed: its harness hard-requires
 * Hub context (HUB_BASE_URL / APP_ID / TARGET_BRANCH) at startup, so a
 * run created without an application crash-loops before its ACP endpoint
 * ever exists.
 */
export const MANAGED_LABEL = "konveyor.io/managed";

/**
 * Marker the operator's curated defaults carry (set at the source in
 * agentic-controller config/defaults/). The operator re-applies those objects
 * with a forced server-side apply on every reconcile and prunes by this
 * label, so an edit made here reverts and a delete is re-created.
 */
export const MANAGED_BY_LABEL = "app.kubernetes.io/managed-by";
export const OPERATOR_DEFAULTS_MANAGER = "agentic-controller-defaults";

/**
 * Names the operator's related-image variable on a shipped default with a
 * `spec.image`: the operator writes that variable's release image into
 * `spec.image` (agentic-controller `config/defaults/README.md`). The
 * shipped Agents run the Java agent image.
 */
export const RELATED_IMAGE_ANNOTATION = "konveyor.io/related-image";
export const AGENT_JAVA_RELATED_IMAGE = "RELATED_IMAGE_AGENT_JAVA";

/** Stamped on runs at create so per-application views are a label selector. */
export const APPLICATION_LABEL = "konveyor.io/application";

/**
 * Labels the controller stamps on the AgentRun of each workflow stage
 * (`internal/controller/doc.go`): the AgentWorkflowRun's name and the
 * stage's name. Test runs (AgentRuns started directly) carry neither.
 */
export const WORKFLOW_RUN_LABEL = "konveyor.io/agentworkflowrun";
export const STAGE_LABEL = "konveyor.io/stage";

export const PARAM_SOURCES_ANNOTATION = "konveyor.io/param-sources";
export const CREDENTIAL_SOURCES_ANNOTATION = "konveyor.io/credential-sources";
export const SOURCE_APPLICATION_REPOSITORY_URL =
  "konveyor.io/application-repository-url";
export const SOURCE_APPLICATION_REPOSITORY_BRANCH =
  "konveyor.io/application-repository-branch";
export const SOURCE_APPLICATION_IDENTITY = "konveyor.io/application-identity";

export function parseSourcesAnnotation(
  agent: Pick<AgentResource, "metadata"> | undefined,
  annotation: string = PARAM_SOURCES_ANNOTATION
): Record<string, string> {
  const raw = agent?.metadata?.annotations?.[annotation];
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed))
      return {};
    const out: Record<string, string> = {};
    for (const [name, source] of Object.entries(parsed)) {
      if (typeof source === "string" && source.trim() !== "")
        out[name] = source;
    }
    return out;
  } catch {
    return {};
  }
}

// ------------------------------------------------------ BUILTIN_AGENT_IMAGES

/**
 * The hub has no image-catalog endpoint, so the agent designer's image
 * field is free text. These are suggestions only (not validated against):
 * the image the controller's shipped default Agents run
 * (agentic-controller `config/defaults`). Any other image ref is valid.
 */
export const BUILTIN_AGENT_IMAGES: string[] = [
  "quay.io/konveyor/agent-java:latest",
];

// --------------------------------------------------------------- SkillCard

/**
 * Load policy. `skill` (default) is listed to the agent by name and
 * description and loaded on demand via `load_skill`; `rule` is injected
 * into every prompt of every Agent that references it (ADR 0014/0015).
 */
export type SkillCardType = "skill" | "rule";

/**
 * How the controller delivers a card's content to the sandbox, reported in
 * status post agentic-controller#157. Absent on older controllers.
 */
export type SkillDeliveryMode = "image" | "inline" | "source";

/**
 * SkillCard condition (image cards only, post agentic-controller#188)
 * reporting a best-effort registry check that the referenced artifact
 * actually exists, distinct from Ready, which only means the ref was
 * accepted. True/ArtifactPresent when the manifest was found,
 * False/ArtifactMissing on a definitive not-found (the run would
 * ImagePullBackOff), Unknown/ResolveInconclusive when the check could not
 * complete (e.g. a private registry the controller cannot authenticate to,
 * where the pod may still pull with its own imagePullSecrets). Absent on
 * older controllers and on non-image cards.
 */
export const SKILL_RESOLVABLE_CONDITION = "Resolvable";

/**
 * Reason of the SkillCollection `Ready` condition (False) while the Job that
 * reads the skills in `spec.image` runs: progress, not a fault
 * (`skillcollection_enumerate.go`).
 */
export const SKILL_COLLECTION_ENUMERATING_REASON = "Enumerating";

/**
 * One skill (an AgentSkills.io directory). Exactly one of `image`, `source`,
 * `inline` is set; every field is optional here so pre-#157 objects still
 * parse. Use `skillSourceKind()` from `@app/utils/skills` to pick the source.
 */
export interface SkillCardSpec {
  displayName?: string;
  description?: string;
  /** OCI image holding the skill (or several, and then `subPath` selects one). */
  image?: string;
  /** Directory of the skill inside the image or repository. */
  subPath?: string;
  /** Git repository URL. */
  source?: string;
  /** Branch, tag or commit for `source`; unset clones the default branch on every run. */
  ref?: string;
  /** A single SKILL.md (YAML frontmatter + markdown), delivered as a ConfigMap. */
  inline?: string;
  tags?: string[];
  type?: SkillCardType;
  version?: string;
}

export interface SkillCard {
  apiVersion?: string;
  kind?: string;
  metadata: ObjectMeta;
  spec: SkillCardSpec;
  status?: {
    observedGeneration?: number;
    /** Image cards only. */
    resolvedImage?: string;
    deliveryMode?: SkillDeliveryMode;
    conditions?: Condition[];
  };
}

// --------------------------------------------------------- SkillCollection

/**
 * Label the controller stamps on SkillCards it creates while enumerating a
 * collection's `spec.image` (value = the collection name).
 */
export const SKILL_COLLECTION_LABEL = "konveyor.io/skillcollection";

/**
 * One explicit member: `name` plus exactly one of `skillCardRef` | `image` |
 * `source`. `ref`/`subPath`/`type` apply to image and source entries only;
 * a `skillCardRef` entry's `type` is ignored (the card carries its own).
 */
export interface SkillCollectionSkillRef {
  name: string;
  skillCardRef?: string;
  image?: string;
  source?: string;
  ref?: string;
  subPath?: string;
  type?: SkillCardType;
}

/**
 * Either an explicit `skills` list (≥ 1 entry) or, post-#157, an `image` the
 * controller enumerates into one owned SkillCard per skill found. The two are
 * mutually exclusive.
 */
export interface SkillCollectionSpec {
  version?: string;
  image?: string;
  /** Load policy applied to every skill enumerated from `image`. */
  type?: SkillCardType;
  skills?: SkillCollectionSkillRef[];
}

export interface SkillCollection {
  apiVersion?: string;
  kind?: string;
  metadata: ObjectMeta;
  spec: SkillCollectionSpec;
  status?: {
    observedGeneration?: number;
    conditions?: Condition[];
    /**
     * Names of the SkillCards the controller generates when it enumerates
     * `spec.image`. Unset for a `skills` list: its `image` and `source`
     * entries get no SkillCard.
     */
    resolvedSkills?: string[];
  };
}

// ----------------------------------------------------------------- Gateway

export interface GatewayModel {
  name: string;
  contextWindow: number;
  tier?: string;
}

/** One Gateway = one provider/model endpoint (post-#100 shape). */
export interface Gateway {
  apiVersion?: string;
  kind?: string;
  metadata: ObjectMeta;
  spec: {
    /**
     * Runtime provider id ("anthropic", "openai", "aws_bedrock", ...). The
     * controller normalizes it (lowercase, `-` to `_`), so "aws-bedrock" is
     * accepted too.
     */
    provider: string;
    endpoint: string;
    /** key absent = whole-Secret credential (e.g. AWS SigV4) via envFrom. */
    credentialRef: { secretName: string; key?: string };
    model: GatewayModel;
  };
  status?: {
    observedGeneration?: number;
    connectionVerified?: boolean;
    /** Hash of the credential the last successful verification used. */
    verifiedCredentialHash?: string;
    conditions?: Condition[];
  };
}

// ---------------------------------------------------------- AgentWorkflow

export const STAGE_NAME_PATTERN = /^[a-z]([a-z0-9-]*[a-z0-9])?$/;

// ---------------------------------------------------------- AgentWorkflow

export interface AgentWorkflowStage {
  name: string;
  agentRef: string;
  instructions?: string;
  execution?: ExecutionSpec;
}

export interface AgentWorkflowSpec {
  guide?: string;
  stages: AgentWorkflowStage[];
  /** Workflow-scoped declarations rendered under params.json.workflow. */
  params?: AgentParam[];
}

export interface AgentWorkflow {
  apiVersion?: string;
  kind?: string;
  metadata: ObjectMeta;
  spec: AgentWorkflowSpec;
  status?: { observedGeneration?: number; conditions?: Condition[] };
}

// ------------------------------------------------------- AgentWorkflowRun

export type AgentWorkflowRunPhase =
  "Pending" | "Running" | "Succeeded" | "Failed";

// ------------------------------------------------------- AgentWorkflowRun

export interface AgentWorkflowRunStageStatus {
  name: string;
  phase: AgentRunPhase;
  agentRunName?: string;
  agentRef?: string;
  instructions?: string;
  execution?: ExecutionSpec;
}

export interface AgentWorkflowRunStatus {
  phase?: AgentRunPhase;
  observedGeneration?: number;
  currentStage?: string;
  stages?: AgentWorkflowRunStageStatus[];
  guide?: string;
  /** Snapshotted workflow parameter declarations. */
  params?: AgentParam[];
  startTime?: string;
  completionTime?: string;
  conditions?: Condition[];
}

export interface AgentWorkflowRun {
  apiVersion?: string;
  kind?: string;
  metadata: ObjectMeta;
  spec: {
    workflowRef: string;
    /** Name of a Gateway, propagated to every stage's AgentRun. */
    gateway?: string;
    params?: AgentRunParam[];
    env?: EnvVar[];
    envFrom?: EnvFromSource[];
    fileMounts?: FileMount[];
    /** Seconds a finished run (and its stage AgentRuns) is kept. */
    ttlSecondsAfterFinished?: number;
  };
  status?: AgentWorkflowRunStatus;
}

// -------------------------------------------------------- naming / helpers

export const RESOURCE_NAME_PATTERN = /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/;

export const TARGET_BRANCH_PREFIX = "konveyor/migration-";

export function defaultTargetBranch(): string {
  return `${TARGET_BRANCH_PREFIX}${Math.floor(Date.now() / 1000)}`;
}

/** An ASCII control character, a space, or a character a refname refuses. */
const isForbiddenInRefname = (character: string) => {
  const code = character.charCodeAt(0);
  return code <= 0x20 || code === 0x7f || "~^:?*[\\".includes(character);
};

/**
 * Why the harness cannot check out `branch`: go-git refuses these names when it
 * creates `refs/heads/<branch>`. Surrounding spaces do not count, as the run
 * dialog trims them.
 */
export function invalidTargetBranchReason(branch: string): string | undefined {
  const name = branch.trim();
  if (!name) return "Target branch is required";
  if ([...name].some(isForbiddenInRefname))
    return "Branch name cannot contain spaces, control characters or any of ~ ^ : ? * [ \\";
  if (name.includes("..")) return 'Branch name cannot contain ".."';
  if (name.includes("@{")) return 'Branch name cannot contain "@{"';
  if (name.startsWith("-")) return 'Branch name cannot start with "-"';
  if (name.endsWith(".")) return 'Branch name cannot end with "."';
  const parts = name.split("/");
  if (parts.some((part) => part === ""))
    return 'Branch name cannot start or end with "/", or contain "//"';
  if (parts.some((part) => part.startsWith(".") || part.endsWith(".lock")))
    return 'No part of a branch name can start with "." or end with ".lock"';
  if (parts.some((part) => part === "@"))
    return 'No part of a branch name can be "@"';
  return undefined;
}

export const RUN_ENV = {
  HUB_BASE_URL: "HUB_BASE_URL",
  HUB_TOKEN: "HUB_TOKEN",
  APP_ID: "APP_ID",
  TARGET_BRANCH: "TARGET_BRANCH",
} as const;

/** The Hub coordinates + branch a run was created with, from its spec.env. */
export interface RunHubCoordinates {
  appId?: string;
  targetBranch?: string;
  hubBaseUrl?: string;
  hasToken: boolean;
}

/**
 * Extract the Hub coordinates from a run's (or workflow run's) spec.env.
 * `hasToken` says whether that env has a HUB_TOKEN entry, with or without a
 * plain value. A run the Hub created has none: the Hub writes only
 * HUB_BASE_URL there and passes the token in a Secret, through spec.envFrom.
 */
export function runHubCoordinates(
  env: EnvVar[] | undefined
): RunHubCoordinates {
  const value = (name: string) => env?.find((e) => e.name === name)?.value;
  return {
    appId: value(RUN_ENV.APP_ID),
    targetBranch: value(RUN_ENV.TARGET_BRANCH),
    hubBaseUrl: value(RUN_ENV.HUB_BASE_URL),
    hasToken: env?.some((e) => e.name === RUN_ENV.HUB_TOKEN) ?? false,
  };
}

// ----------------------------------------------------------------- RunApi

export interface CreateRunInput {
  agentRef: string;
  params?: Record<string, string>;
  instructions?: string;
  applicationRef?: string;
  targetBranch?: string;
  /** Gateway name; omit to let the controller default (single-gateway Agent). */
  gateway?: string;
  /** Invocation supervision mode; defaults to auto in the controller. */
  mode?: ExecutionMode;
  /** Let the agent ask the viewer questions (spec.execution.askUser). */
  askUser?: boolean;
}

export interface CreateWorkflowRunInput {
  workflowRef: string;
  params?: Record<string, string>;
  instructions?: string;
  applicationRef?: string;
  targetBranch?: string;
  /** Gateway name; omit to let the controller default (single-gateway Agent). */
  gateway?: string;
}

export interface RunApi {
  listAgents(): Promise<AgentResource[]>;
  getAgent(name: string): Promise<AgentResource>;
  listRuns(): Promise<AgentRun[]>;
  createRun(input: CreateRunInput): Promise<AgentRun>;
  getRun(name: string): Promise<AgentRun>;
  listWorkflows(): Promise<AgentWorkflow[]>;
  listWorkflowRuns(): Promise<AgentWorkflowRun[]>;
  getWorkflowRun(name: string): Promise<AgentWorkflowRun>;
  createWorkflowRun(input: CreateWorkflowRunInput): Promise<AgentWorkflowRun>;
}

// ---------------------------------------------------------------- waiting

const IS_TERMINAL_PHASE: Record<ProposedRunPhase, boolean> = {
  Pending: false,
  Running: false,
  Succeeded: true,
  Failed: true,
  Cancelled: true,
};

/**
 * True for a phase after which a run never changes, with the proposed
 * `Cancelled` (`ProposedRunPhase`), which no controller reports today.
 */
export function isTerminalPhase(p?: ProposedRunPhase): boolean {
  return p != null && IS_TERMINAL_PHASE[p] === true;
}

export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(
        signal?.reason instanceof Error ? signal.reason : new Error("Aborted")
      );
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}
