import { isAxiosError } from "axios";

import { getAxiosErrorMessage } from "../utils/utils";

export type AgenticErrorReason =
  "NotFound" | "AlreadyExists" | "Invalid" | "Unavailable" | "Unknown";

export interface AgenticFailure {
  reason: AgenticErrorReason;
  /** The form field of the value that the Hub refused, when it names one. */
  field?: string;
  /** The Hub's message. Of an `Invalid`, only why the value was refused. */
  detail: string;
}

/**
 * One map for every form. `spec.type` is the provider's: the skill form shows no
 * field error for its load policy.
 */
const FORM_FIELDS: Readonly<Record<string, string>> = {
  "metadata.name": "name",
  "spec.displayName": "name",
  "spec.description": "description",
  "spec.capabilities": "capabilities",
  "spec.prompt": "prompt",
  "spec.gateways": "model",
  "spec.skillCards": "skills",
  "spec.skillCollections": "skillCollections",
  "spec.params": "parameters",
  "spec.provider": "providerId",
  "spec.model.name": "model",
  "spec.type": "providerType",
  "spec.endpoint": "endpoint",
  "spec.identity": "credentialId",
  "spec.skills": "skills",
  "spec.inline": "content",
  "spec.source": "repoUrl",
  "spec.ref": "repoBranch",
  "spec.subPath": "repoPath",
  "spec.image": "imageRef",
};

// The messages of Kubernetes, as the Hub passes them on.
const NOT_FOUND = /^\S+ "[^"]*" not found$/;
const ALREADY_EXISTS = /^\S+ "[^"]*" already exists$/;
const INVALID = /^\S+ "[^"]*" is invalid: \[?(.*?)\]?$/s;
// `<path>: <type>: <detail>`
const CAUSE =
  /^([A-Za-z0-9_.[\]]+): (?:Invalid value|Required value|Unsupported value|Duplicate value|Too long|Too many|Forbidden|Not found)(?:: (.*))?$/s;
const QUOTED_VALUE = /^(?:"(?:[^"\\]|\\.)*"|\S+): /;

/** `spec.params[0].name` is about the field of `spec.params`. */
const fieldOf = (path: string): string | undefined => {
  const plain = path.replace(/\[[^\]]*\]/g, "");
  const prefix = Object.keys(FORM_FIELDS).find(
    (known) => plain === known || plain.startsWith(`${known}.`)
  );
  return prefix != null ? FORM_FIELDS[prefix] : undefined;
};

const invalidCause = (causes: string) => {
  const first = causes.split(/, (?=[A-Za-z0-9_.[\]]+: )/)[0];
  const cause = CAUSE.exec(first);
  if (cause == null) return { detail: causes };
  const [, path, rest = ""] = cause;
  // Drops the value the message repeats when an explanation follows it.
  const detail = QUOTED_VALUE.test(rest)
    ? rest.replace(QUOTED_VALUE, "")
    : rest;
  return { field: fieldOf(path), detail: detail || first };
};

const UNAVAILABLE = new Set([502, 503, 504]);

/**
 * What a failed Hub request says; undefined for any other error. The Hub
 * answers 500 for a taken name and for a value that is not valid, so the
 * message tells them apart.
 */
export const readAgenticError = (
  error: unknown
): AgenticFailure | undefined => {
  if (!isAxiosError(error)) return undefined;
  const status = error.response?.status;
  const detail = getAxiosErrorMessage(error).trim();

  if (status == null) return { reason: "Unavailable", detail };
  if (status === 404 || NOT_FOUND.test(detail)) {
    return { reason: "NotFound", detail };
  }
  if (ALREADY_EXISTS.test(detail)) return { reason: "AlreadyExists", detail };
  const invalid = INVALID.exec(detail);
  if (invalid != null) {
    return { reason: "Invalid", ...invalidCause(invalid[1]) };
  }
  if (UNAVAILABLE.has(status)) return { reason: "Unavailable", detail };
  return { reason: "Unknown", detail };
};

export const agenticErrorReason = (error: unknown) =>
  readAgenticError(error)?.reason;

/**
 * The Hub answers 204 to a rename and drops it, so it is refused before any
 * request.
 */
export class RenameNotSupportedError extends Error {
  constructor(currentName: string, requestedName: string) {
    super(
      `"${currentName}" cannot be renamed to "${requestedName}": the name is set when it is created.`
    );
    this.name = "RenameNotSupportedError";
  }
}

export const assertNotRenamed = (
  current: { name: string },
  requestedName: string
) => {
  if (requestedName.trim() !== current.name.trim()) {
    throw new RenameNotSupportedError(current.name, requestedName);
  }
};

export interface StartedPlanRun {
  name: string;
  applicationId: number;
}

export interface NotStartedApplication {
  applicationId: number;
  reason: string;
  /** The Hub gave no answer, so its run may exist. */
  isOutcomeUnknown?: boolean;
  /** Another start refuses it too. */
  isApplicationGone?: boolean;
}

/**
 * Each application is started on its own: one that fails does not stop the
 * rest.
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
