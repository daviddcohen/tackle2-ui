/**
 * Application migration views: the Hub's aggregate while
 * `applicationMigrations` is on (`toApplicationMigrationMap`), else
 * composed on the client from the AgentWorkflowRuns list, the Hub's
 * migration paths (`targetProfilePlans`) and the client preflight
 * (`run-eligibility.ts`), with the fields only the aggregate serves left
 * out (`toApplicationMigrations`).
 */
import type * as Crd from "@app/api/agentic/contract";
import { isTerminalPhase } from "@app/api/agentic/contract";
import type {
  ApplicationMigrationResource,
  MigrationPathResource,
  ProposedWorkflow,
  ProposedWorkflowRun,
} from "@app/api/agentic/proposed";

import {
  CredentialIdentity,
  RunnableApplication,
  applicationRunBlocker,
} from "../run-eligibility";
import {
  heldReason,
  waitingReason,
  workflowRunFailureReason,
} from "../run-outcome";
import {
  ApplicationMigrationMap,
  ApplicationMigrationPath,
  ApplicationMigrationStageExecution,
  ApplicationMigrationView,
  ApplicationPreflightStatus,
  PlanRunBlocker,
  RunStatus,
} from "../types";

import {
  NameIndex,
  toDisplayName,
  toEntityRef,
  toRunApplication,
} from "./common";
import { toPlanRunId } from "./plan-runs";
import { toPlanRunBlocker } from "./plans";

/** Why the client preflight blocks an application. */
export type PreflightBlock =
  | { kind: "notConfigured" }
  | {
      kind: "inProgress";
      /** Why the run has not started (`waitingReason`), when it waits. */
      waiting?: string;
    }
  | { kind: "noRepository" }
  | { kind: "unsupportedRepository" }
  | { kind: "noCredential" }
  | { kind: "noModel"; agent: string }
  | { kind: "severalModels"; agent: string; models: string[] }
  | { kind: "missingParameter"; agent: string; parameter: string }
  | { kind: "notReady"; message?: string };

/** A plan run blocker as a preflight block: the stage Agent by its name. */
export const toPreflightBlock = (blocker: PlanRunBlocker): PreflightBlock =>
  blocker.kind === "notReady"
    ? blocker
    : { ...blocker, agent: blocker.agent.name };

/** The words for a block: the REST layer passes translated ones. */
export type PreflightReasons = (block: PreflightBlock) => string;

export interface MigrationComposition {
  applicationIds: readonly number[];
  /** Every AgentWorkflowRun. */
  runs: readonly ProposedWorkflowRun[];
  /** The Hub's migration paths, only while `targetProfilePlans` is on. */
  migrationPaths?: readonly MigrationPathResource[];
  /**
   * Hub applications by id, for the repository and credential checks;
   * absent: not checked.
   */
  applications?: ReadonlyMap<number, RunnableApplication>;
  /**
   * Every Hub identity, for the default source credential; absent when
   * they cannot be read: then only a credential linked to the application
   * counts, and none is not reported.
   */
  identities?: readonly CredentialIdentity[];
  /** Workflows by name, for plan names and the stage Model check. */
  workflows?: ReadonlyMap<string, ProposedWorkflow>;
  /** Agents by name, for the stage Model check; absent: not checked. */
  agents?: ReadonlyMap<string, Crd.AgentResource>;
  /** Read `awaitingDecision` (`stageApproval`). */
  stageApproval?: boolean;
  reasons: PreflightReasons;
}

const ofApplication = (run: ProposedWorkflowRun, applicationId: number) =>
  toRunApplication(run.metadata, run.spec.env)?.id === applicationId;

const startOf = (run: ProposedWorkflowRun) =>
  run.status?.startTime ?? run.metadata.creationTimestamp ?? "";

/** The application's latest workflow run: the one that started last. */
const latestRunOf = (
  runs: readonly ProposedWorkflowRun[],
  applicationId: number
) =>
  runs
    .filter((run) => ofApplication(run, applicationId))
    .reduce<
      ProposedWorkflowRun | undefined
    >((latest, run) => (latest == null || startOf(run) > startOf(latest) ? run : latest), undefined);

const runStatusOf = (
  run: ProposedWorkflowRun,
  stageApproval: boolean
): {
  status: RunStatus;
  stages: ApplicationMigrationStageExecution[];
  /** The stage starting: Pending, its AgentRun created, the run going on. */
  starting?: string;
} => {
  const stages = (run.status?.stages ?? []).map(
    (stage): ApplicationMigrationStageExecution => {
      const phase: RunStatus =
        stageApproval &&
        stage.awaitingDecision != null &&
        !isTerminalPhase(stage.phase)
          ? "AwaitingApproval"
          : (stage.phase ?? "Pending");
      return {
        stageName: stage.displayName?.trim() || stage.name,
        phase,
        ...(stage.completionTime != null
          ? { completedAt: stage.completionTime }
          : {}),
      };
    }
  );
  const status = stages.some(({ phase }) => phase === "AwaitingApproval")
    ? "AwaitingApproval"
    : (run.status?.phase ?? "Pending");
  const starting = isTerminalPhase(status)
    ? undefined
    : stages.find(
        ({ phase }, at) =>
          phase === "Pending" && run.status?.stages?.[at]?.agentRunName != null
      )?.stageName;
  return { status, stages, ...(starting != null ? { starting } : {}) };
};

/**
 * The stage a run is at: the waiting one, else the running, else failed
 * (else the starting one, `runStatusOf`).
 */
const currentStageOf = (stages: ApplicationMigrationStageExecution[]) =>
  (["AwaitingApproval", "Running", "Failed"] as const)
    .map((phase) => stages.find((stage) => stage.phase === phase))
    .find((stage) => stage != null)?.stageName;

const pathsOf = (
  paths: readonly MigrationPathResource[],
  applicationId: number
) =>
  paths.filter((path) =>
    path.applications.some(({ id }) => id === applicationId)
  );

const composeOne = (
  applicationId: number,
  composition: MigrationComposition
): ApplicationMigrationView => {
  const {
    runs,
    migrationPaths,
    applications,
    identities,
    workflows,
    agents,
    stageApproval = false,
    reasons,
  } = composition;
  const planNames: NameIndex = new Map(
    [...(workflows?.values() ?? [])].map((workflow) => [
      workflow.metadata.name ?? "",
      toDisplayName(workflow.metadata, workflow.spec),
    ])
  );
  const paths =
    migrationPaths != null ? pathsOf(migrationPaths, applicationId) : [];
  const runnable = paths.filter((path) => path.workflow != null);
  const defaultPath = runnable.length === 1 ? runnable[0] : undefined;
  // Without the paths (`targetProfilePlans` off) no target profile can name
  // a plan and any plan runs on any application: configured, so the run
  // state shows rather than "not configured".
  const configured = migrationPaths == null || runnable.length > 0;
  const latest = latestRunOf(runs, applicationId);
  const current = latest != null ? runStatusOf(latest, stageApproval) : null;

  const block = ((): ReturnType<PreflightReasons> | undefined => {
    if (migrationPaths != null && !configured) {
      return reasons({ kind: "notConfigured" });
    }
    if (current != null && !isTerminalPhase(current.status)) {
      // A run that waits (its plan not Ready) keeps the application until
      // it starts by itself once the plan is fixed: say so, with why.
      const waiting = waitingReason(latest?.status);
      return reasons(
        waiting != null
          ? { kind: "inProgress", waiting }
          : { kind: "inProgress" }
      );
    }
    const application = applications?.get(applicationId);
    const applicationBlocker =
      application != null
        ? applicationRunBlocker(application, identities)
        : undefined;
    if (applicationBlocker != null) return reasons(applicationBlocker);
    const workflow =
      defaultPath?.workflow != null
        ? workflows?.get(defaultPath.workflow)
        : undefined;
    const blocker =
      workflow != null
        ? toPlanRunBlocker(workflow, agents ?? new Map())
        : undefined;
    return blocker != null ? reasons(toPreflightBlock(blocker)) : undefined;
  })();
  const preflight: ApplicationPreflightStatus =
    block != null ? "blocked" : "ready";

  const migrationPathViews =
    migrationPaths != null
      ? paths.map(
          (path): ApplicationMigrationPath => ({
            archetype: { ...path.archetype },
            targetProfile: { ...path.targetProfile },
            ...(path.workflow != null
              ? { plan: toEntityRef(path.workflow, planNames) }
              : {}),
          })
        )
      : undefined;
  const updatedAt =
    latest?.status?.completionTime ??
    (latest != null ? startOf(latest) || undefined : undefined);
  const waiting = waitingReason(latest?.status);
  const held = heldReason(latest?.status);
  const failure = workflowRunFailureReason(latest?.status);

  return {
    configured,
    ...(defaultPath != null
      ? {
          targetProfile: { ...defaultPath.targetProfile },
          archetype: { ...defaultPath.archetype },
          plan: toEntityRef(defaultPath.workflow ?? "", planNames),
        }
      : {}),
    ...(latest != null
      ? {
          planRun: {
            id: toPlanRunId(latest),
            name: latest.status?.displayName?.trim() || toPlanRunId(latest),
          },
          planRunPlan: toEntityRef(latest.spec.workflowRef, planNames),
        }
      : {}),
    ...(migrationPathViews != null
      ? { migrationPaths: migrationPathViews }
      : {}),
    preflight,
    ...(block != null ? { preflightReason: block } : {}),
    ...(current != null
      ? {
          runPhase: current.status,
          currentStage: currentStageOf(current.stages) ?? current.starting,
        }
      : {}),
    ...(waiting != null ? { waitingReason: waiting } : {}),
    ...(held != null ? { heldReason: held } : {}),
    ...(failure != null ? { failureReason: failure } : {}),
    intervention:
      current?.status === "AwaitingApproval" ? "actionRequired" : "none",
    stages: current?.stages ?? [],
    ...(latest != null && startOf(latest) !== ""
      ? { startedAt: startOf(latest) }
      : {}),
    ...(updatedAt != null ? { updatedAt } : {}),
  };
};

/**
 * The composed migration view of each application, keyed by id. It is
 * configured when one of its paths has a plan, or always while the paths
 * are not read. It always carries a preflight: blocked with a reason when
 * the application has no plan (only known while the paths are read), its
 * latest run has not ended, it has no repository or one that is not Git,
 * it has no source credential, or its default plan cannot run (a stage
 * Agent without a Model, a plan not Ready); ready otherwise.
 */
export const toApplicationMigrations = (
  composition: MigrationComposition
): ApplicationMigrationMap =>
  Object.fromEntries(
    composition.applicationIds.map((applicationId) => [
      applicationId,
      composeOne(applicationId, composition),
    ])
  );

/** The Hub's aggregates, keyed by application id. */
export const toApplicationMigrationMap = (
  resources: readonly ApplicationMigrationResource[]
): ApplicationMigrationMap =>
  Object.fromEntries(
    resources.map(({ application, ...view }) => [application.id, view])
  );
