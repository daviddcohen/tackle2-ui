import { AxiosError } from "axios";

import {
  ApplicationMigrationMap,
  ApplicationMigrationView,
  EntityId,
  PlanRun,
  Readiness,
  isActivePlanRun,
  isAwaitingDecision,
  isTerminalRunPhase,
} from "@app/agentic";

/** True for an id the API can be asked about (no `""`, `"NaN"` or `"undefined"`). */
export const isUsableId = (id: EntityId | null | undefined): id is EntityId =>
  id != null &&
  id.trim() !== "" &&
  id !== "NaN" &&
  id !== "undefined" &&
  id !== "null";

export const POLL_FAST_MS = 3000;
export const POLL_RUN_MS = 5000;
/**
 * While the only active work waits for a human decision nothing changes on
 * its own; keep a slow poll so a decision made elsewhere still shows up.
 */
export const POLL_AWAITING_DECISION_MS = 30000;

/** Poll interval for a set of plan runs: fast while one progresses on its own. */
export const planRunsPollInterval = (runs: PlanRun[]): number | false => {
  const active = runs.filter(isActivePlanRun);
  if (active.length === 0) return false;
  return active.every((run) => isAwaitingDecision(run.status))
    ? POLL_AWAITING_DECISION_MS
    : POLL_RUN_MS;
};

export const hasPendingVerification = (
  items: { verificationStatus: string }[] | undefined
) => (items ?? []).some((item) => item.verificationStatus === "pending");

type ReadinessHolder = { readiness?: Readiness; isEnumerating?: boolean };

/**
 * Poll interval for objects that carry the Hub's Ready condition: fast while
 * one shown reads not Ready, or is still being read (an image collection),
 * because the controller turns it Ready by itself once what it waits on is
 * (a Model verified, a referenced object created), and a Start or Run that
 * it holds should then release without a reload.
 */
export const readinessPollInterval = (
  items: readonly (ReadinessHolder | undefined)[] | undefined
): number | false =>
  (items ?? []).some(
    (item) => item?.readiness?.ready === false || item?.isEnumerating === true
  )
    ? POLL_FAST_MS
    : false;

/** Poll interval for migration views: fast while a run progresses on its own. */
export const migrationsPollInterval = (
  map: ApplicationMigrationMap | undefined
): number | false => {
  const active = Object.values(map ?? {}).filter(
    (migration: ApplicationMigrationView) =>
      migration.runPhase != null && !isTerminalRunPhase(migration.runPhase)
  );
  if (active.length === 0) return false;
  return active.every(
    (migration) => migration.intervention === "actionRequired"
  )
    ? POLL_AWAITING_DECISION_MS
    : POLL_FAST_MS;
};

export type OnError = (err: AxiosError) => void;

/** `enabled: false` skips the request (for example where agentic is off). */
export interface AgenticListQueryOptions {
  enabled?: boolean;
}
