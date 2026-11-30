import { AxiosError, AxiosHeaders, isAxiosError } from "axios";

import {
  AgenticErrorReason,
  AgenticRequestError,
  RenameNotSupportedError,
  assertNotRenamed,
} from "../../../agentic/errors";
import { isAgenticRbacError } from "../../../utils/agentic";
import { getAxiosErrorMessage } from "../../../utils/utils";

export { RenameNotSupportedError, assertNotRenamed, isAgenticRbacError };

/**
 * Where the Hub's Kubernetes messages point (`spec.params[0]`,
 * `metadata.name`), mapped to the domain request field they are about.
 * Indexes are ignored and the longest matching prefix wins, so
 * `{ "spec.params": "parameters" }` covers `spec.params[2].name`.
 */
export type FieldPaths = Readonly<Record<string, string>>;

/** Every resource: its `metadata.name` is the request's `name`. */
const COMMON_FIELDS: FieldPaths = { "metadata.name": "name" };

/**
 * A failed agentic request with its reason. It is still the AxiosError the
 * request failed with (same status, response and message), so
 * `isNotFoundError`, `getAxiosErrorMessage` and the retry policy treat it as
 * before.
 */
export class AgenticHubError extends AxiosError implements AgenticRequestError {
  readonly agenticReason: AgenticErrorReason;
  readonly field?: string;
  readonly detail: string;

  constructor(
    source: AxiosError,
    reason: AgenticErrorReason,
    detail: string,
    field?: string
  ) {
    super(
      source.message,
      source.code,
      source.config,
      source.request,
      source.response
    );
    this.name = "AgenticHubError";
    this.agenticReason = reason;
    this.detail = detail;
    if (field != null) this.field = field;
  }
}

// Kubernetes status messages, as the Hub passes them on in `{ error }`
// (apimachinery `NewNotFound`, `NewAlreadyExists`, `NewInvalid`).
const NOT_FOUND = /^\S+ "[^"]*" not found$/;
const ALREADY_EXISTS = /^\S+ "[^"]*" already exists$/;
const INVALID = /^\S+ "[^"]*" is invalid: \[?(.*?)\]?$/s;
// One cause of an Invalid: `<path>: <type>: <detail>`.
const CAUSE =
  /^([A-Za-z0-9_.[\]]+): (?:Invalid value|Required value|Unsupported value|Duplicate value|Too long|Too many|Forbidden|Not found)(?:: (.*))?$/s;
// The rejected value an Invalid cause starts its detail with.
const QUOTED_VALUE = /^(?:"(?:[^"\\]|\\.)*"|\S+): /;

const fieldOf = (path: string, fields: FieldPaths): string | undefined => {
  const all = { ...COMMON_FIELDS, ...fields };
  const plain = path.replace(/\[[^\]]*\]/g, "");
  const match = Object.keys(all)
    .filter((prefix) => plain === prefix || plain.startsWith(`${prefix}.`))
    .sort((a, b) => b.length - a.length)[0];
  return match != null ? all[match] : undefined;
};

/** An Invalid's first cause: the field it names and its explanation. */
const invalidCause = (causes: string, fields: FieldPaths) => {
  const first = causes.split(/, (?=[A-Za-z0-9_.[\]]+: )/)[0];
  const cause = CAUSE.exec(first);
  if (cause == null) return { detail: causes };
  const [, path, rest = ""] = cause;
  // `Invalid value: "Smoke_Bad": a lowercase ...`: drop the echoed value
  // when an explanation follows it.
  const detail = QUOTED_VALUE.test(rest)
    ? rest.replace(QUOTED_VALUE, "")
    : rest;
  return { field: fieldOf(path, fields), detail: detail || first };
};

const UNAVAILABLE = new Set([502, 503, 504]);

/**
 * Classifies a failed Hub request. The Hub answers Kubernetes AlreadyExists
 * and Invalid with 500 and the Kubernetes message in `{ error }`, so those
 * are told apart by message, not status. Anything that is not an
 * AxiosError is returned as it is.
 */
export const toAgenticError = (
  error: unknown,
  fields: FieldPaths = {}
): unknown => {
  if (!isAxiosError(error) || error instanceof AgenticHubError) return error;
  const status = error.response?.status;
  const message = getAxiosErrorMessage(error).trim();
  const classify = (
    reason: AgenticErrorReason,
    detail = message,
    field?: string
  ) => new AgenticHubError(error, reason, detail, field);

  if (status == null) return classify("Unavailable");
  if (status === 401) return classify("Unauthorized");
  if (status === 403 || isAgenticRbacError(error)) return classify("Forbidden");
  if (status === 404 || NOT_FOUND.test(message)) return classify("NotFound");
  if (ALREADY_EXISTS.test(message)) {
    return classify("AlreadyExists", message, fieldOf("metadata.name", fields));
  }
  const invalid = INVALID.exec(message);
  if (invalid != null) {
    const { field, detail } = invalidCause(invalid[1], fields);
    return classify("Invalid", detail, field);
  }
  if (status === 400) return classify("BadRequest");
  if (UNAVAILABLE.has(status)) return classify("Unavailable");
  return classify("Unknown");
};

/**
 * Runs a Hub request and classifies its failure (`toAgenticError`), naming
 * fields with `fields`.
 */
export const hubCall = async <T>(
  request: Promise<T> | (() => Promise<T>),
  fields?: FieldPaths
): Promise<T> => {
  try {
    return await (typeof request === "function" ? request() : request);
  } catch (error) {
    throw toAgenticError(error, fields);
  }
};

/**
 * Refuses, before any write, a fan-out to resources that are not on the Hub:
 * `wanted` names that are not among `names`.
 */
export const assertAllExist = (
  wanted: Set<string>,
  names: string[],
  label: string
) => {
  const missing = [...wanted].filter((name) => !names.includes(name));
  if (missing.length > 0) {
    throw new Error(`${label} not found: ${missing.join(", ")}.`);
  }
};

/**
 * Refuses, without a request, a proposed route whose capability is off: the
 * Hub does not serve it. `NotFound` is the 404 such a route answers, where
 * the readers take a 404 as "not reported" (the skills resolve);
 * `Unavailable` where a 404 would read as "nothing yet" (logs and
 * transcripts).
 */
export const notServed = (
  path: string,
  reason: "NotFound" | "Unavailable"
): AgenticHubError => {
  const message = `${path} is not served by this Hub`;
  const source = new AxiosError(
    message,
    AxiosError.ERR_BAD_REQUEST,
    undefined,
    undefined,
    reason === "NotFound"
      ? {
          status: 404,
          statusText: "Not Found",
          data: { error: message },
          headers: {},
          config: { headers: new AxiosHeaders() },
        }
      : undefined
  );
  return new AgenticHubError(source, reason, message);
};
