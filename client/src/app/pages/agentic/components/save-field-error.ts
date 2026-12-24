import { readAgenticError } from "@app/agentic/errors";

/**
 * The form field that a failed save is about, with its message. Undefined when
 * the form has no such field, and the form then shows a notification. `taken`
 * is for a name that is in use.
 */
export const saveFieldError = <TField extends string>(
  error: unknown,
  fields: readonly TField[],
  taken: { field: TField; message: string }
): { field: TField; message: string } | undefined => {
  const failure = readAgenticError(error);
  if (failure?.reason === "AlreadyExists") {
    return fields.includes(taken.field) ? taken : undefined;
  }
  if (failure?.reason !== "Invalid") return undefined;
  const field = fields.find((name) => name === failure.field);
  return field != null ? { field, message: failure.detail } : undefined;
};
