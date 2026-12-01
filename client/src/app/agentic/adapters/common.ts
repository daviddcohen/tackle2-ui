import type { Condition, EnvVar, ObjectMeta } from "@app/api/agentic/contract";
import {
  APPLICATION_LABEL,
  MANAGED_BY_LABEL,
  OPERATOR_DEFAULTS_MANAGER,
  READY_CONDITION,
  runHubCoordinates,
} from "@app/api/agentic/contract";

import { toNewResourceName, toResourceName } from "../resource-names";
import { EntityId, EntityRef, HubRef, Readiness } from "../types";

// The adapters' plan stage names use them; pages import them from
// `@app/agentic`.
export { toNewResourceName, toResourceName };

/**
 * Annotation holding the display name of an Agent, Gateway (Model),
 * SkillCollection or AgentWorkflow (Plan), set at create. The Hub keeps
 * annotations on create and drops metadata changes on update, so it is
 * written once; a resource without it is shown by its `metadata.name`.
 * SkillCards have `spec.displayName` instead.
 */
export const DISPLAY_NAME_ANNOTATION = "konveyor.io/display-name";

/**
 * A resource's display name: the proposed `spec.displayName` when `spec`
 * has one (`entityDescriptions`), else its annotation, else its
 * `metadata.name`.
 */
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
 * Which proposed spec fields a write may carry: the Hub decodes strictly,
 * so each is written only while its capability is on. The REST layer reads
 * the capabilities and passes them; adapters never read them.
 */
export interface ProposedFields {
  /** `spec.displayName` and `spec.description` (`entityDescriptions`). */
  descriptions?: boolean;
  /** Agent `spec.capabilities` (`agentCapabilities`). */
  agentCapabilities?: boolean;
  /** Gateway `spec.identity` (`modelCredentials`). */
  credentials?: boolean;
}

/**
 * The proposed `displayName` and `description` a write carries: both when
 * `descriptions` is on (a cleared description is removed), neither when
 * off, so the Hub never sees a field it does not know.
 */
export const toDescribedSpec = (
  request: { name: string; description?: string },
  proposed: ProposedFields = {}
): { displayName?: string; description?: string } =>
  proposed.descriptions
    ? {
        displayName: request.name.trim(),
        description: request.description?.trim() || undefined,
      }
    : {};

/**
 * The metadata a create writes for a display name: the resource name
 * derived from it (`toNewResourceName`) and the display-name annotation.
 */
export const toCreateMetadata = (displayName: string): ObjectMeta => ({
  name: toNewResourceName(displayName),
  annotations: { [DISPLAY_NAME_ANNOTATION]: displayName.trim() },
});

/**
 * When the spec was last written: the latest `managedFields` entry that is
 * not a status update (each writer records its time there). Undefined when
 * the Hub serves no managed fields.
 */
export const toUpdateTime = (metadata: ObjectMeta): string | undefined =>
  (metadata.managedFields ?? [])
    .filter(({ subresource, time }) => subresource !== "status" && time != null)
    .map(({ time }) => time as string)
    .sort()
    .pop();

/**
 * A resource's Ready condition (or the condition `type`). Undefined until
 * the controller set it, while it is Unknown, and while it was set for an
 * older spec (its `observedGeneration`, or the status's when it has none,
 * below `metadata.generation`, right after an edit): it says nothing about
 * the current one yet. `toReadinessPending` reads the same generations.
 */
export const toReadiness = (
  resource: {
    metadata?: ObjectMeta;
    status?: { conditions?: Condition[]; observedGeneration?: number };
  },
  type = READY_CONDITION
): Readiness | undefined => {
  const ready = resource.status?.conditions?.find(
    (condition) => condition.type === type
  );
  if (ready == null || ready.status === "Unknown") return undefined;
  const generation = resource.metadata?.generation;
  const observed =
    ready.observedGeneration ?? resource.status?.observedGeneration;
  if (generation != null && observed != null && observed < generation) {
    return undefined;
  }
  const message = ready.message?.trim();
  return ready.status === "True"
    ? { ready: true }
    : { ready: false, ...(message ? { message } : {}) };
};

/**
 * A key for the spec whose Ready condition (or `type`) the controller has
 * not reported yet: its uid (or name) and `metadata.generation`, set while
 * the condition is missing or was set for an older generation, as right
 * after a create or an edit. Undefined once it reports, and for a resource
 * with no generation.
 */
export const toReadinessPending = (
  resource: {
    metadata?: ObjectMeta;
    status?: { conditions?: Condition[]; observedGeneration?: number };
  },
  type = READY_CONDITION
): string | undefined => {
  const generation = resource.metadata?.generation;
  if (generation == null) return undefined;
  const ready = resource.status?.conditions?.find(
    (condition) => condition.type === type
  );
  const observed =
    ready?.observedGeneration ?? resource.status?.observedGeneration;
  if (ready != null && (observed == null || observed >= generation)) {
    return undefined;
  }
  return `${resource.metadata?.uid ?? resource.metadata?.name ?? ""}@${generation}`;
};

/** `readinessPending` for a domain object, when `toReadinessPending` sets it. */
export const withReadinessPending = (
  resource: Parameters<typeof toReadinessPending>[0]
): { readinessPending?: string } => {
  const readinessPending = toReadinessPending(resource);
  return readinessPending != null ? { readinessPending } : {};
};

/**
 * Display names by entity id. Agentic CRDs reference each other by
 * `metadata.name` only, so a mapper that needs a ref's display name (a Skill's
 * `spec.displayName`, a Hub application name) takes one of these. Without it
 * the ref's name is the id.
 */
export type NameIndex = ReadonlyMap<EntityId, string>;

/** Hub application names by Hub application id. */
export type ApplicationNameIndex = ReadonlyMap<number, string>;

/** Builds a `NameIndex` from already-mapped domain entities. */
export const toNameIndex = (
  entities: readonly { id: EntityId; name: string }[]
): NameIndex => new Map(entities.map(({ id, name }) => [id, name]));

/** The domain id of a CRD object: its `metadata.name`. */
export const toEntityId = (metadata: ObjectMeta): EntityId =>
  metadata.name ?? "";

export const toEntityRef = (ref: string, names?: NameIndex): EntityRef => ({
  id: ref,
  name: names?.get(ref) ?? ref,
});

/**
 * The Hub application a run belongs to: the `konveyor.io/application` label,
 * else the `APP_ID` env the creating client sent.
 */
export const toRunApplication = (
  metadata: ObjectMeta,
  env: EnvVar[] | undefined,
  applicationNames?: ApplicationNameIndex
): HubRef | undefined => {
  const raw =
    metadata.labels?.[APPLICATION_LABEL] ?? runHubCoordinates(env).appId;
  const id = raw != null ? Number(raw) : NaN;
  if (!Number.isInteger(id)) return undefined;
  return { id, name: applicationNames?.get(id) ?? `#${id}` };
};

/**
 * True for the operator's curated default content. The operator owns these
 * objects and reverts any change on its next reconcile, so the UI offers no
 * edit or delete for them: users create their own instead.
 */
export function isOperatorManaged(resource: {
  metadata: { labels?: Record<string, string> };
}): boolean {
  return (
    resource.metadata.labels?.[MANAGED_BY_LABEL] === OPERATOR_DEFAULTS_MANAGER
  );
}
