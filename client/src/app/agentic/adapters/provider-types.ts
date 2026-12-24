import { toProviderTypeId } from "./models";

/** A type outside `PROVIDER_TYPES` reads as it is. */
export const providerTypeLabel = (
  t: (key: string, options?: Record<string, unknown>) => string,
  id: string
): string => {
  const typeId = toProviderTypeId(id);
  return typeId != null ? t(`agentic.provider.types.${typeId}`) : id;
};
