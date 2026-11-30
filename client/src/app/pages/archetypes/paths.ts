import { generatePath } from "react-router-dom";

import { TablePersistenceKeyPrefix } from "@app/Constants";
import { DevPaths } from "@app/Paths";
import { Archetype } from "@app/api/models";

/**
 * An archetype, open in the drawer of the archetypes table, on its Details
 * tab, which lists its skills.
 */
export const archetypePath = (id: number) => {
  const prefix = TablePersistenceKeyPrefix.archetypes;
  return `${DevPaths.archetypes}?${new URLSearchParams({
    [`${prefix}:activeItem`]: String(id),
  })}`;
};

/** An archetype's target profiles page, where a migration plan is assigned to a profile. */
export const targetProfilesPath = (archetypeId: number) =>
  generatePath(DevPaths.archetypeTargetProfiles, {
    archetypeId: String(archetypeId),
  });

export const targetProfilePath = (archetypeId: number, profileId: number) =>
  `${targetProfilesPath(archetypeId)}#target-profile-${profileId}`;

/**
 * Target profiles are owned by archetypes, so their route must include that
 * owner. Undefined while the owner is unknown.
 */
export const targetProfileOwnerPath = (
  profileId: number,
  archetypes: Archetype[]
) => {
  const owner = archetypes.find((archetype) =>
    archetype.profiles?.some((profile) => profile.id === profileId)
  );
  return owner ? targetProfilePath(owner.id, profileId) : undefined;
};
