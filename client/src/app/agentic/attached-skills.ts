import {
  EntityRef,
  HubSkillAssociationScope,
  Skill,
  SkillLoadPolicy,
} from "./types";

export interface AttachedSkill {
  skill: EntityRef;
  loadPolicy?: SkillLoadPolicy;
}

interface SkillOwner {
  scope: HubSkillAssociationScope;
  id: number;
}

const isAttachedTo = (skill: Skill, owner: SkillOwner) =>
  skill.associations?.some(
    (association) =>
      association.scope === owner.scope && association.resource.id === owner.id
  ) ?? false;

export const attachedSkillIds = (skills: Skill[], owner: SkillOwner) =>
  skills.filter((skill) => isAttachedTo(skill, owner)).map((skill) => skill.id);

/** Only the skills attached directly to the owner. */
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
