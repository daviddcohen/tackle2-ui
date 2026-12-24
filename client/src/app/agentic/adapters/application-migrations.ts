import { group } from "radash";

import type * as Crd from "@app/api/agentic/contract";
import type {
  ApplicationMigrationResource,
  MigrationPathResource,
  ProposedWorkflow,
  ProposedWorkflowRun,
} from "@app/api/agentic/proposed";

import { getCurrentStage, isTerminalRunPhase } from "../projection";
import {
  CredentialIdentity,
  RunnableApplication,
  applicationRunBlocker,
} from "../run-eligibility";
import { workflowRunFailureReason } from "../run-outcome";
import {
  ApplicationMigrationMap,
  ApplicationMigrationView,
  ApplicationPreflightStatus,
  ModelProjection,
  PlanRunBlocker,
} from "../types";

import {
  NameIndex,
  toDisplayName,
  toEntityRef,
  toRunApplication,
  toRunStatus,
} from "./common";
import { latestRun, toPlanRun, workflowRunCreation } from "./plan-runs";
import { toPlanRunBlocker } from "./plans";

export type PreflightBlock =
  | {
      kind: "inProgress";
      /** Why the run has not started. */
      waiting?: string;
    }
  | { kind: "noRepository" }
  | { kind: "unsupportedRepository" }
  | { kind: "noCredential" }
  | PlanRunBlocker;

export type PreflightReasons = (block: PreflightBlock) => string;

export interface MigrationComposition {
  applicationIds: readonly number[];
  runs: readonly ProposedWorkflowRun[];
  /**
   * Absent when the Hub does not serve them (`targetProfilePlans`) or they
   * cannot be read.
   */
  migrationPaths?: readonly MigrationPathResource[];
  applications?: ReadonlyMap<number, RunnableApplication>;
  /** Absent when they cannot be read. */
  identities?: readonly CredentialIdentity[];
  /** Keyed by the name of the resource. */
  workflows?: ReadonlyMap<string, ProposedWorkflow>;
  /** Keyed by the name of the resource. */
  agents?: ReadonlyMap<string, Crd.AgentResource>;
  models?: ModelProjection[];
  stageApproval?: boolean;
  reasons: PreflightReasons;
}

const pathsOf = (
  paths: readonly MigrationPathResource[],
  applicationId: number
) =>
  paths.filter((path) =>
    // Go writes the empty list of an archetype without applications as null.
    path.applications?.some(({ id }) => id === applicationId)
  );

const toPlanRef = (workflow: string | undefined, planNames: NameIndex) =>
  workflow != null ? toEntityRef(workflow, planNames) : undefined;

const composeOne = (
  applicationId: number,
  composition: MigrationComposition,
  ownRuns: readonly ProposedWorkflowRun[],
  planNames: NameIndex
): ApplicationMigrationView => {
  const {
    migrationPaths,
    applications,
    identities,
    workflows,
    agents,
    models,
    stageApproval = false,
    reasons,
  } = composition;
  const paths =
    migrationPaths != null ? pathsOf(migrationPaths, applicationId) : [];
  const runnable = paths.filter((path) => path.workflow != null);
  const defaultPath = runnable.length === 1 ? runnable[0] : undefined;
  const latest = latestRun(ownRuns, workflowRunCreation);
  const planRun = latest && toPlanRun(latest, { planNames, stageApproval });
  const startedAt =
    latest?.status?.startTime ?? latest?.metadata.creationTimestamp;

  const block = ((): string | undefined => {
    if (planRun != null && !isTerminalRunPhase(planRun.status)) {
      return reasons({ kind: "inProgress", waiting: planRun.waitingReason });
    }
    const application = applications?.get(applicationId);
    const applicationBlocker =
      application && applicationRunBlocker(application, identities);
    if (applicationBlocker != null) return reasons(applicationBlocker);
    const workflow = workflows?.get(defaultPath?.workflow ?? "");
    const blocker = workflow && toPlanRunBlocker(workflow, agents, models);
    return blocker && reasons(blocker);
  })();

  return {
    // Without the paths it is not known whether a plan is assigned, so the
    // status of the run is shown.
    configured: migrationPaths == null || runnable.length > 0,
    targetProfile: defaultPath?.targetProfile,
    archetype: defaultPath?.archetype,
    plan: toPlanRef(defaultPath?.workflow, planNames),
    planRun: planRun && { id: planRun.name, name: planRun.name },
    planRunPlan: planRun?.plan,
    migrationPaths:
      migrationPaths &&
      paths.map(({ archetype, targetProfile, workflow }) => ({
        archetype,
        targetProfile,
        plan: toPlanRef(workflow, planNames),
      })),
    preflight: block != null ? "blocked" : "ready",
    preflightReason: block,
    runPhase: planRun?.status,
    currentStage: planRun && getCurrentStage(planRun)?.stageRun.name,
    waitingReason: planRun?.waitingReason,
    heldReason: planRun?.heldReason,
    failureReason: workflowRunFailureReason(latest?.status),
    intervention:
      planRun?.status === "AwaitingApproval" ? "actionRequired" : "none",
    stages: (planRun?.stageRuns ?? []).map(({ name, status, completedAt }) => ({
      stageName: name,
      phase: status,
      completedAt,
    })),
    startedAt,
    updatedAt: latest?.status?.completionTime ?? startedAt,
  };
};

/**
 * The migration view of each application, composed for a Hub that does not
 * serve its own (`applicationMigrations`).
 */
export const toApplicationMigrations = (
  composition: MigrationComposition
): ApplicationMigrationMap => {
  // Group the runs once: an inventory has thousands of applications and runs.
  const runsByApplication = group(
    composition.runs,
    ({ metadata, spec }) => toRunApplication(metadata, spec.env)?.id ?? ""
  );
  const planNames: NameIndex = new Map(
    [...(composition.workflows?.values() ?? [])].map((workflow) => [
      workflow.metadata.name ?? "",
      toDisplayName(workflow.metadata, workflow.spec),
    ])
  );
  return Object.fromEntries(
    composition.applicationIds.map((applicationId) => [
      applicationId,
      composeOne(
        applicationId,
        composition,
        runsByApplication[applicationId] ?? [],
        planNames
      ),
    ])
  );
};

/** A preflight of a newer Hub that the UI does not know blocks a start. */
const toPreflight = (
  preflight: ApplicationPreflightStatus
): ApplicationPreflightStatus =>
  preflight === "ready" || preflight === "reviewRequired"
    ? preflight
    : "blocked";

/**
 * Reads the views of a Hub that serves them (`applicationMigrations`), keyed by
 * application id. Go writes an empty list as null.
 */
export const toApplicationMigrationMap = (
  resources: readonly ApplicationMigrationResource[] | null
): ApplicationMigrationMap =>
  Object.fromEntries(
    (resources ?? []).map(
      ({ application, preflight, runPhase, stages, result, ...view }) => [
        application.id,
        {
          ...view,
          preflight: preflight != null ? toPreflight(preflight) : undefined,
          // Go writes an absent phase as "".
          runPhase: runPhase ? toRunStatus(runPhase) : undefined,
          result: result && { ...result, commits: result.commits ?? [] },
          stages: (stages ?? []).map((stage) => ({
            ...stage,
            phase: toRunStatus(stage.phase),
          })),
        },
      ]
    )
  );
