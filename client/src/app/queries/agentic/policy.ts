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

type ReadinessHolder = {
  readiness?: Readiness;
  isEnumerating?: boolean;
  readinessPending?: string;
};

/**
 * How long a spec whose readiness the controller has not reported yet is
 * read again: long enough for a controller that is behind, bounded so a
 * Hub whose controller is down is not read every few seconds forever.
 */
export const READINESS_PENDING_MS = 60000;

/** When each pending spec (`readinessPending`) was first read. */
const pendingSince = new Map<string, number>();

const awaitsController = (key: string): boolean => {
  const now = Date.now();
  const since = pendingSince.get(key);
  if (since == null || since > now) {
    pendingSince.set(key, now);
    return true;
  }
  return now - since < READINESS_PENDING_MS;
};

/**
 * Poll interval for objects that carry the Hub's Ready condition: fast while
 * one shown reads not Ready, or is still being read (an image collection),
 * because the controller turns it Ready by itself once what it waits on is
 * (a Model verified, a referenced object created), and a Start or Run that
 * it holds should then release without a reload. Fast too while the
 * controller has not reported on one's current spec (`readinessPending`,
 * right after a create or an edit, when the read can beat it), for at most
 * `READINESS_PENDING_MS`.
 */
export const readinessPollInterval = (
  items: readonly (ReadinessHolder | undefined)[] | undefined
): number | false =>
  (items ?? []).some(
    (item) =>
      item?.readiness?.ready === false ||
      item?.isEnumerating === true ||
      (item?.readinessPending != null &&
        awaitsController(item.readinessPending))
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
