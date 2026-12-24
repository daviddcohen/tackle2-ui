import { TFunction } from "i18next";

import {
  AgentUse,
  EntityId,
  EntityRef,
  Skill,
  SkillCollection,
  SkillPlacement,
  SkillPlan,
} from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { Archetype, Ref } from "@app/api/models";
import { SkillOwnerType } from "@app/api/rest/agentic";
import { sortedNames } from "@app/pages/agentic/agents/agent-usage";
import { universalComparator } from "@app/utils/utils";

/**
 * What can hold a skill, in the order the pages list it, with the name of its
 * texts in `terms` and in `agentic.skill.usageSummary`.
 */
export const OWNER_KEYS: Record<SkillOwnerType, string> = {
  agent: "agents",
  skillCollection: "skillCollections",
  archetype: "archetypes",
  targetProfile: "targetProfiles",
  application: "applications",
};

/** What can hold a skill on this Hub. */
export const servedOwnerTypes = (): SkillOwnerType[] =>
  capabilities.hubScopeSkills
    ? (Object.keys(OWNER_KEYS) as SkillOwnerType[])
    : ["agent", "skillCollection"];

/** What the skill is attached to on this Hub; undefined when not known. */
export const servedAssociations = ({
  associations,
}: Pick<Skill, "associations">) =>
  associations?.filter(({ scope }) => servedOwnerTypes().includes(scope));

/** One count per type, given the type of each owner: ["2 agents", "1 archetype"]. */
export const ownerCounts = (t: TFunction, types: SkillOwnerType[]): string[] =>
  servedOwnerTypes().flatMap((type) => {
    const count = types.filter((other) => other === type).length;
    return count > 0
      ? [t(`agentic.skill.usageSummary.${OWNER_KEYS[type]}`, { count })]
      : [];
  });

export const getCollectionsContainingSkill = (
  skill: Pick<Skill, "id">,
  collections: SkillCollection[]
): SkillCollection[] =>
  collections.filter((collection) =>
    collection.skills.some((member) => member.id === skill.id)
  );

/**
 * The agents with the skill that were created outside the Hub: the Agents list,
 * and so `skill.associations`, leaves them out.
 */
export const unlistedAgentsWithSkill = (
  skillId: EntityId,
  agentUses: AgentUse[]
): EntityRef[] =>
  agentUses
    .filter(({ isListed, skillIds }) => !isListed && skillIds.includes(skillId))
    .map(({ id, name }) => ({ id, name }));

/** The type of each thing the skill is attached to, unlisted agents included. */
export const attachedTypes = (
  skill: Pick<Skill, "id" | "associations">,
  agentUses: AgentUse[] = []
): SkillOwnerType[] => [
  ...(servedAssociations(skill) ?? []).map(({ scope }) => scope),
  ...unlistedAgentsWithSkill(skill.id, agentUses).map(() => "agent" as const),
];

/** Anchor of the "Used by agents" section on the collection page. */
export const USED_BY_AGENTS_ID = "used-by-agents";

export const getAgentsUsingCollection = (
  collectionId: EntityId,
  agentUses: AgentUse[]
): AgentUse[] =>
  agentUses
    .filter(({ collectionIds }) => collectionIds.includes(collectionId))
    .sort((a, b) => universalComparator(a.name, b.name));

/** Numbered stages in order, then "Every stage" (no `stage`). */
const placementOrder = ({ stage }: SkillPlacement) =>
  stage?.order ?? Number.MAX_SAFE_INTEGER;

/**
 * The plans that get the skill (`counted`) and those that exclude it at every
 * stage. An archetype gives its skills to its applications' runs of any plan,
 * not to a plan, so its placements are left out.
 */
export const skillPlanRows = (plans: readonly SkillPlan[]) => {
  const rows = plans
    .map(({ plan, placements }) => ({
      plan,
      placements: placements
        // Without an origin the UI can name, the plan still gets the skill.
        .filter(
          ({ from }) =>
            from.length === 0 || from.some(({ kind }) => kind !== "archetype")
        )
        .map((placement) => ({
          ...placement,
          from: placement.from.filter(({ kind }) => kind !== "archetype"),
        }))
        .sort((a, b) => placementOrder(a) - placementOrder(b)),
    }))
    .filter(({ placements }) => placements.length > 0)
    .sort((a, b) => universalComparator(a.plan.name, b.plan.name));
  const isExcluded = ({ placements }: SkillPlan) =>
    placements.every(({ excluded }) => excluded);
  return {
    counted: rows.filter((row) => !isExcluded(row)),
    excluded: rows.filter(isExcluded),
  };
};

/** The archetypes' applications by name, each once: one can be in several. */
export const archetypeMembers = (
  archetypeIds: readonly number[],
  archetypes: readonly Archetype[]
): Ref[] => {
  const members = archetypes
    .filter(({ id }) => archetypeIds.includes(id))
    .flatMap(({ applications }) => applications ?? []);
  return [
    ...new Map(members.map((member) => [member.id, member])).values(),
  ].sort((a, b) => universalComparator(a.name, b.name));
};

/**
 * Why the skill cannot be deleted, if so. The Hub deletes a skill that is in use
 * without asking, so this is the only guard: usage that is not known (undefined)
 * blocks too. The agents are named when one has no page to find it on, or when
 * `associations` does not have them yet.
 */
export const skillDeleteBlockedReason = (
  t: TFunction,
  skill: Skill,
  collections: SkillCollection[] | undefined,
  agentUses: AgentUse[] | undefined
): string | undefined => {
  const { associations } = skill;
  if (associations == null || collections == null || agentUses == null) {
    return t("agentic.common.usageUnchecked");
  }
  const agents = agentUses.filter(({ skillIds }) =>
    skillIds.includes(skill.id)
  );
  if (agents.some(({ isListed }) => !isListed)) {
    return t("agentic.common.usedByNames", { names: sortedNames(agents) });
  }
  const attached = attachedTypes(skill);
  const attachments = ownerCounts(t, attached);
  const collectionCount = getCollectionsContainingSkill(
    skill,
    collections
  ).length;
  if (attachments.length > 0 && collectionCount > 0) {
    return t("agentic.skill.deleteBlockedBoth", {
      attachments,
      collections: t("agentic.skill.collectionCount", {
        count: collectionCount,
      }),
    });
  }
  if (attachments.length > 0) {
    // One attachment names the thing to remove it from; several are "them".
    return attached.length === 1
      ? t(`agentic.skill.deleteBlockedAttachedOne.${attached[0]}`, {
          attachments,
        })
      : t("agentic.skill.deleteBlockedAttached", { attachments });
  }
  if (collectionCount > 0) {
    return t("agentic.skill.deleteBlockedCollections", {
      count: collectionCount,
    });
  }
  // An Agent that names the skill since `associations` were read.
  return agents.length > 0
    ? t("agentic.common.usedByNames", { names: sortedNames(agents) })
    : undefined;
};

/** Why the skill cannot be edited or deleted: the operator or its collection writes it. */
export const skillReadOnlyReason = (
  t: TFunction,
  skill: Skill,
  collections: SkillCollection[] | undefined
): string | undefined => {
  if (skill.operatorManaged) return t("agentic.common.managedByKonveyor");
  if (skill.generatedBy == null) return undefined;
  const collection = collections?.find(({ id }) => id === skill.generatedBy);
  return t("agentic.skill.generatedBy", {
    name: collection?.name ?? skill.generatedBy,
  });
};

/**
 * The agents and other collections that use the skills of an image collection.
 * The controller deletes these skills with the collection, and those that a new
 * image lacks.
 */
export const generatedSkillsInUse = (
  t: TFunction,
  collection: SkillCollection,
  agentUses: readonly AgentUse[],
  collections: readonly SkillCollection[]
): string | undefined => {
  const generated = new Set(collection.skills.map(({ id }) => id));
  const usesGenerated = (skills: readonly EntityId[]) =>
    skills.some((id) => generated.has(id));
  const users = [
    ...agentUses.filter((agent) => usesGenerated(agent.skillIds)),
    ...collections.filter(
      (other) =>
        other.id !== collection.id &&
        usesGenerated(other.skills.map(({ id }) => id))
    ),
  ];
  return users.length > 0
    ? t("agentic.skillCollection.deleteGeneratedInUse", {
        names: sortedNames(users),
      })
    : undefined;
};

export const collectionDeleteMessage = (
  t: TFunction,
  { image, name }: SkillCollection
) =>
  image != null
    ? t("agentic.skillCollection.deleteWithSkillsDescription", { name })
    : t("agentic.skillCollection.deleteDescription", { name });

/**
 * Why the collection cannot be deleted, if so. As for a skill, this is the only
 * guard. An image collection's skills are deleted with it, so their use blocks
 * the delete as well.
 */
export const collectionDeleteBlockedReason = (
  t: TFunction,
  collection: SkillCollection,
  agentUses: AgentUse[] | undefined,
  collections: readonly SkillCollection[] | undefined
): string | undefined => {
  if (agentUses == null) {
    return t("agentic.common.usageUnchecked");
  }
  const agents = getAgentsUsingCollection(collection.id, agentUses);
  if (agents.some(({ isListed }) => !isListed)) {
    return t("agentic.common.usedByNames", { names: sortedNames(agents) });
  }
  if (agents.length > 0) {
    return t("agentic.skillCollection.deleteInUse");
  }
  if (collection.image == null) return undefined;
  if (collections == null) {
    return t("agentic.common.usageUnchecked");
  }
  return generatedSkillsInUse(t, collection, agentUses, collections);
};
