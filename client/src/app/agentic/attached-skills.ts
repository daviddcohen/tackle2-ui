import {
  EntityRef,
  HubSkillAssociationScope,
  Skill,
  SkillLoadPolicy,
} from "./types";

/** One skill attached to an owner. */
export interface AttachedSkill {
  skill: EntityRef;
  loadPolicy?: SkillLoadPolicy;
}

/** A Hub resource skills attach to directly. */
interface SkillOwner {
  scope: HubSkillAssociationScope;
  id: number;
}

/** True when `skill` is attached directly to `owner` (Hub ids are numbers). */
const isAttachedTo = (skill: Skill, owner: SkillOwner) =>
  skill.associations?.some(
    (association) =>
      association.scope === owner.scope && association.resource.id === owner.id
  ) ?? false;

/** The ids of the skills attached directly to `owner`. */
export const attachedSkillIds = (skills: Skill[], owner: SkillOwner) =>
  skills.filter((skill) => isAttachedTo(skill, owner)).map((skill) => skill.id);

/**
 * The skills attached directly to one owner (an archetype, a target profile
 * or an application), from `Skill.associations`.
 */
export const attachedSkillsFor = (
  skills: Skill[],
  scope: HubSkillAssociationScope,
  id: number
): AttachedSkill[] =>
  skills
    .filter((skill) => isAttachedTo(skill, { scope, id }))
    .map((skill) => ({
      skill: { id: skill.id, name: skill.name },
      loadPolicy: skill.loadPolicy,
    }));
