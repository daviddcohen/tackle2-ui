import { EntityId } from "./types";

const RESOURCE_NAME_MAX_LENGTH = 63;

/**
 * Empty when no character can be used, so check the result. Two display names
 * can give the same resource name.
 */
export const toResourceName = (
  text: string,
  maxLength = RESOURCE_NAME_MAX_LENGTH
): string =>
  text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+/, "")
    .slice(0, maxLength)
    .replace(/-+$/, "");

/**
 * Throws when no character can be used, so that a form shows the error instead
 * of the Hub.
 */
export const toNewResourceName = (displayName: string): EntityId => {
  const name = toResourceName(displayName);
  if (name === "") {
    throw new Error(
      `"${displayName}" has no letters or digits to build a resource name from.`
    );
  }
  return name;
};
