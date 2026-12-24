import { EntityId, toResourceName } from "@app/agentic";

/**
 * A resource's name is made from its display name, so "GPT 4o" and "gpt-4o"
 * collide.
 */
export const isTakenName = (
  value: string | undefined,
  entities: readonly { id: EntityId; name: string }[],
  ownId: EntityId | undefined,
  takenNames: readonly string[]
) => {
  const resourceName = toResourceName(value ?? "");
  const names = entities.filter(({ id }) => id !== ownId).map((e) => e.name);
  return (
    resourceName !== "" &&
    [...names, ...takenNames].some(
      (name) => toResourceName(name) === resourceName
    )
  );
};
