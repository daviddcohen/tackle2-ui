import { EntityId, PlanRunBlocker } from "./types";

/**
 * Why an agentic request failed. The REST layer classifies the Hub's answer
 * (`api/rest/agentic/errors.ts`); pages read it through
 * `agenticErrorReason` to show a field error instead of the raw message.
 *
 * - `NotFound`: the resource does not exist (404).
 * - `AlreadyExists`: the name is in use. The Hub answers 500 with the
 *   Kubernetes message ("... already exists").
 * - `Invalid`: the resource failed validation (a CRD rule or the name
 *   format). The Hub answers 500 with the Kubernetes message ("... is
 *   invalid: spec.params[0]: ...").
 * - `BadRequest`: the Hub refused the request body or query (400), for
 *   example a field it does not know.
 * - `Forbidden`: no permission (403), or the Hub's service account lacks
 *   RBAC for the agentic resource.
 * - `Unauthorized`: not signed in (401).
 * - `Unavailable`: no answer, or 502, 503 or 504.
 * - `RenameNotSupported`: an update changed the name, which cannot be
 *   stored (see `RenameNotSupportedError`); no request was sent.
 * - `Unknown`: anything else.
 */
export type AgenticErrorReason =
  | "NotFound"
  | "AlreadyExists"
  | "Invalid"
  | "BadRequest"
  | "Forbidden"
  | "Unauthorized"
  | "Unavailable"
  | "RenameNotSupported"
  | "Unknown";

/** What a classified agentic request error carries, next to its message. */
export interface AgenticRequestError {
  readonly agenticReason: AgenticErrorReason;
  /**
   * The request field the failure is about, named as in the domain request
   * (`name`, `parameters`, `model`, ...), when the Hub names one.
   */
  readonly field?: string;
  /**
   * The Hub's explanation without the resource prefix, for example
   * "a parameter with a default value cannot be required".
   */
  readonly detail: string;
}

/** True for an error the agentic REST layer classified. */
export const isAgenticRequestError = (
  error: unknown
): error is Error & AgenticRequestError =>
  error instanceof Error &&
  typeof (error as Partial<AgenticRequestError>).agenticReason === "string";

/** The reason of a classified agentic request error, else undefined. */
export const agenticErrorReason = (
  error: unknown
): AgenticErrorReason | undefined =>
  isAgenticRequestError(error) ? error.agenticReason : undefined;

/**
 * Thrown before an update whose name differs from the resource's current
 * name, where the name cannot change: the Hub keeps `metadata` on PUT (a
 * rename is answered 204 and silently dropped), and the display-name
 * annotation is written only at create.
 */
export class RenameNotSupportedError
  extends Error
  implements AgenticRequestError
{
  readonly agenticReason = "RenameNotSupported" as const;
  readonly field = "name";
  readonly detail: string;
  readonly id: EntityId;
  readonly currentName: string;
  readonly requestedName: string;

  constructor(id: EntityId, currentName: string, requestedName: string) {
    const detail = `"${currentName}" cannot be renamed to "${requestedName}": the name is set when it is created.`;
    super(detail);
    this.name = "RenameNotSupportedError";
    this.detail = detail;
    this.id = id;
    this.currentName = currentName;
    this.requestedName = requestedName;
  }
}

/**
 * Rename rule for updates where the name cannot change: throws
 * `RenameNotSupportedError` unless `requestedName` is the current name
 * (surrounding spaces aside). Call it before the first request.
 */
export const assertNotRenamed = (
  current: { id: EntityId; name: string },
  requestedName: string
) => {
  if (requestedName.trim() !== current.name.trim()) {
    throw new RenameNotSupportedError(current.id, current.name, requestedName);
  }
};

/**
 * Why a start of application migrations was refused before any write: an
 * application has no plan to run (`noPlan`) or several and no pick
 * (`needsPick`), or a stage Agent of a plan it runs would fail its stage
 * (`noModel`, `severalModels`, `missingParameter`: see `PlanRunBlocker`).
 */
export type StartRefusal =
  | { kind: "noPlan" | "needsPick"; applicationId: number }
  | ({ planId: EntityId } & Exclude<PlanRunBlocker, { kind: "notReady" }>);

/** A start refused before any write; the message is the refusal shown. */
export class StartRefusedError extends Error {
  readonly refusal: StartRefusal;

  constructor(refusal: StartRefusal, message: string) {
    super(message);
    this.name = "StartRefusedError";
    this.refusal = refusal;
  }
}

/** A plan run a start created, with the applications started in it. */
export interface StartedPlanRun {
  planRunId: EntityId;
  planId: EntityId;
  applicationIds: number[];
}

/** An application a start did not start, with the server's reason. */
export interface NotStartedApplication {
  applicationId: number;
  reason: string;
}

/**
 * Thrown by a start of application migrations that started some
 * applications and not others: each application is created on its own, and
 * one the server refuses does not stop the rest. The message says which
 * started and which did not, and why.
 */
export class PartialStartError extends Error {
  readonly created: StartedPlanRun[];
  readonly notStarted: NotStartedApplication[];

  constructor(
    created: StartedPlanRun[],
    notStarted: NotStartedApplication[],
    message: string
  ) {
    super(message);
    this.name = "PartialStartError";
    this.created = created;
    this.notStarted = notStarted;
  }
}
