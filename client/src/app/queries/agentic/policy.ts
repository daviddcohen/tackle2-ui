import { AxiosError } from "axios";

import { DEFAULT_REFETCH_INTERVAL } from "@app/Constants";
import {
  ApplicationMigrationMap,
  ApplicationMigrationView,
  EntityId,
  PlanRun,
  Readiness,
  VerificationStatus,
  isActivePlanRun,
  isAwaitingDecision,
  isTerminalRunPhase,
} from "@app/agentic";

/** A page opened on a bad address must not ask the Hub for "/agents/NaN". */
export const isUsableId = (id: EntityId | null | undefined): id is EntityId =>
  id != null &&
  id.trim() !== "" &&
  id !== "NaN" &&
  id !== "undefined" &&
  id !== "null";

export const POLL_FAST_MS = 3000;
export const POLL_RUN_MS = 5000;
/** A decision made elsewhere still has to show up. */
export const POLL_AWAITING_DECISION_MS = 30000;

export const planRunsPollInterval = (runs: PlanRun[]): number | false => {
  const active = runs.filter(isActivePlanRun);
  if (active.length === 0) return false;
  return active.every((run) => isAwaitingDecision(run.status))
    ? POLL_AWAITING_DECISION_MS
    : POLL_RUN_MS;
};

export const readinessPollInterval = (
  items: readonly ({ readiness?: Readiness } | undefined)[] = []
): number | false =>
  items.some((item) => item != null && item.readiness?.ready !== true)
    ? DEFAULT_REFETCH_INTERVAL
    : false;

export const verificationPollInterval = (
  items: readonly { verificationStatus: VerificationStatus }[] = []
): number | false =>
  items.some(
    ({ verificationStatus }) =>
      verificationStatus === "pending" || verificationStatus === "unreachable"
  )
    ? DEFAULT_REFETCH_INTERVAL
    : false;

/**
 * Not the fast interval: without `applicationMigrations`, each poll reads
 * several whole lists.
 */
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
    : POLL_RUN_MS;
};

export type OnError = (err: AxiosError) => void;

export interface AgenticListQueryOptions {
  enabled?: boolean;
}
