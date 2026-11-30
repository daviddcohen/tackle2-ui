import { isAgenticRequestError } from "@app/agentic/errors";

/**
 * The form field a failed save is about, with the message to show on it: a
 * name the Hub already has (AlreadyExists, on the field the name came from,
 * with that field's message in `takenMessages`), or a field the Hub refused
 * (Invalid, with the Hub's explanation). Undefined for any other failure,
 * and for a field that is not one of `fields`: the page shows those as a
 * notification.
 */
export const saveFieldError = <TField extends string>(
  error: unknown,
  fields: readonly TField[],
  takenMessages: Partial<Record<TField, string>>
): { field: TField; message: string } | undefined => {
  if (!isAgenticRequestError(error)) return undefined;
  if (error.agenticReason === "AlreadyExists") {
    // A taken name the Hub does not place is the resource's name.
    const field = fields.find((name) => name === (error.field ?? "name"));
    const message = field != null ? takenMessages[field] : undefined;
    return field != null && message != null ? { field, message } : undefined;
  }
  const field = fields.find(
    (name) => error.agenticReason === "Invalid" && name === error.field
  );
  return field != null ? { field, message: error.detail } : undefined;
};
