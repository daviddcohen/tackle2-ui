import { EntityId } from "./types";

/**
 * The longest resource name a create writes: a Kubernetes object name
 * (RFC 1123 label length).
 */
export const RESOURCE_NAME_MAX_LENGTH = 63;

/**
 * Turns display text into a Kubernetes resource name (lowercase letters,
 * digits and hyphens, at most `maxLength` characters, starts and ends
 * alphanumeric). Returns `""` when nothing usable is left, so the caller must
 * validate. A create writes this name, and two display names that map to the
 * same resource name collide, so forms use it for their duplicate-name check.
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
 * The resource name a create writes for a display name: `toResourceName`,
 * checked. Throws when the display name has no usable character (for example
 * only punctuation), so a form can show the error instead of the Hub
 * answering 400/500.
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
