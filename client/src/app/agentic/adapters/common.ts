import type { Condition, EnvVar, ObjectMeta } from "@app/api/agentic/contract";
import {
  APPLICATION_LABEL,
  MANAGED_BY_LABEL,
  OPERATOR_DEFAULTS_MANAGER,
  READY_CONDITION,
  runHubCoordinates,
} from "@app/api/agentic/contract";
import type { ProposedRunPhase } from "@app/api/agentic/proposed";

import type { ProposedCapabilities } from "../capabilities";
import { toNewResourceName, toResourceName } from "../resource-names";
import { EntityId, EntityRef, HubRef, Readiness, RunStatus } from "../types";

export { toNewResourceName, toResourceName };

export const toRunStatus = (
  phase: ProposedRunPhase | "AwaitingApproval" = "Pending"
): RunStatus => (phase === "Cancelled" ? "Canceled" : phase);

/**
 * Written once, at create: the Hub drops changes to metadata on an update.
 * Skills have `spec.displayName` instead.
 */
export const DISPLAY_NAME_ANNOTATION = "konveyor.io/display-name";

export const toDisplayName = (metadata: ObjectMeta, spec?: object): string => {
  const proposed =
    spec != null &&
    "displayName" in spec &&
    typeof spec.displayName === "string"
      ? spec.displayName.trim()
      : "";
  return (
    proposed ||
    metadata.annotations?.[DISPLAY_NAME_ANNOTATION]?.trim() ||
    toEntityId(metadata)
  );
};

/**
 * The Hub refuses fields it does not know, so neither is sent without the
 * capability.
 */
export const toDescribedSpec = (
  request: { name: string; description?: string },
  { entityDescriptions }: Partial<ProposedCapabilities>
): { displayName?: string; description?: string } =>
  entityDescriptions
    ? {
        displayName: request.name.trim(),
        description: request.description?.trim() || undefined,
      }
    : {};

export const toCreateMetadata = (displayName: string): ObjectMeta => ({
  name: toNewResourceName(displayName),
  annotations: { [DISPLAY_NAME_ANNOTATION]: displayName.trim() },
});

/** The last change of the spec: status updates do not count. */
export const toUpdateTime = (metadata: ObjectMeta): string | undefined =>
  (metadata.managedFields ?? [])
    .filter(({ subresource, time }) => subresource !== "status" && time != null)
    .map(({ time }) => time as string)
    .sort()
    .pop();

interface ConditionedResource {
  metadata?: ObjectMeta;
  status?: { conditions?: Condition[]; observedGeneration?: number };
}

/**
 * A condition the controller set for the current spec: undefined while it is
 * Unknown or, right after an edit, still about an older spec.
 */
export const currentCondition = (
  { metadata, status }: ConditionedResource,
  type = READY_CONDITION
): Condition | undefined => {
  const condition = status?.conditions?.find((one) => one.type === type);
  const observed = condition?.observedGeneration ?? status?.observedGeneration;
  return condition?.status === "Unknown" ||
    (observed ?? Infinity) < (metadata?.generation ?? 0)
    ? undefined
    : condition;
};

export const toReadiness = (
  resource: ConditionedResource,
  type?: string
): Readiness | undefined => {
  const condition = currentCondition(resource, type);
  if (condition == null) return undefined;
  const message = condition.message?.trim();
  return condition.status === "True"
    ? { ready: true }
    : { ready: false, ...(message ? { message } : {}) };
};

/**
 * Resources reference each other by `metadata.name` only, so a read that shows
 * display names needs one of these.
 */
export type NameIndex = ReadonlyMap<EntityId, string>;

export type ApplicationNameIndex = ReadonlyMap<number, string>;

export const toNameIndex = (
  entities: readonly { id: EntityId; name: string }[]
): NameIndex => new Map(entities.map(({ id, name }) => [id, name]));

export const toEntityId = (metadata: ObjectMeta): EntityId =>
  metadata.name ?? "";

export const toEntityRef = (ref: string, names?: NameIndex): EntityRef => ({
  id: ref,
  name: names?.get(ref) ?? ref,
});

export const toRunApplication = (
  metadata: ObjectMeta,
  env: EnvVar[] | undefined,
  applicationNames?: ApplicationNameIndex
): HubRef | undefined => {
  const raw =
    metadata.labels?.[APPLICATION_LABEL] || runHubCoordinates(env).appId;
  // `Number("")` is 0.
  if (raw == null || !/^\d+$/.test(raw)) return undefined;
  const id = Number(raw);
  return { id, name: applicationNames?.get(id) ?? `#${id}` };
};

/**
 * The operator reverts changes to the fields that it installs and creates a
 * deleted object again, so the UI offers no edit or delete for its objects. It
 * installs no Model on an Agent, so that one can be set.
 */
export function isOperatorManaged(resource: {
  metadata: { labels?: Record<string, string> };
}): boolean {
  return (
    resource.metadata.labels?.[MANAGED_BY_LABEL] === OPERATOR_DEFAULTS_MANAGER
  );
}
