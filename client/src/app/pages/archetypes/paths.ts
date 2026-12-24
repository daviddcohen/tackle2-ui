import { generatePath } from "react-router";

import { TablePersistenceKeyPrefix } from "@app/Constants";
import { DevPaths } from "@app/Paths";
import { Archetype } from "@app/api/models";

/** The archetype's row, with its drawer open. */
export const archetypePath = (id: number) => {
  const prefix = TablePersistenceKeyPrefix.archetypes;
  return `${DevPaths.archetypes}?${new URLSearchParams({
    [`${prefix}:activeItem`]: String(id),
  })}`;
};

export const targetProfilesPath = (archetypeId: number) =>
  generatePath(DevPaths.archetypeTargetProfiles, {
    archetypeId: String(archetypeId),
  });

/** The target profiles page, with this profile's row selected. */
export const targetProfilePath = (archetypeId: number, profileId: number) =>
  `${targetProfilesPath(archetypeId)}#target-profile-${profileId}`;

/** The page of a target profile; undefined while its archetype is unknown. */
export const targetProfileOwnerPath = (
  profileId: number,
  archetypes: Archetype[]
) => {
  const owner = archetypes.find((archetype) =>
    archetype.profiles?.some((profile) => profile.id === profileId)
  );
  return owner ? targetProfilePath(owner.id, profileId) : undefined;
};
