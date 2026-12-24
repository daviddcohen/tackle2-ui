/**
 * The Hub answers an update with no content. The status is left out: it was
 * about the spec before.
 */
export const asSaved = <T extends { spec: unknown; status?: unknown }>(
  current: T,
  spec: T["spec"]
): T => ({ ...current, spec, status: undefined });
