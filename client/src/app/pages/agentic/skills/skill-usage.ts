import { TFunction } from "i18next";
import { useTranslation } from "react-i18next";

import {
  Agent,
  AgentSkillUse,
  EntityId,
  Skill,
  SkillAssociation,
  SkillAssociationScope,
  SkillCollection,
} from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { Archetype } from "@app/api/models";

/** "Attached to" order: agent, archetype, target profile, application. */
const associationScopeOrder: SkillAssociationScope[] = [
  "agent",
  "archetype",
  "targetProfile",
  "application",
];

/**
 * The scopes a skill can be attached to on this Hub, in "Attached to" order:
 * agents only without `hubScopeSkills`.
 */
export const servedAssociationScopes = (): SkillAssociationScope[] =>
  capabilities.hubScopeSkills ? associationScopeOrder : ["agent"];

export interface SkillAssociationRow {
  association: SkillAssociation;
  /** The name shown: a target profile adds its archetype to tell profiles apart. */
  name: string;
}

const associationRows = (
  t: TFunction,
  associations: SkillAssociation[],
  archetypes: Archetype[]
): SkillAssociationRow[] =>
  associations
    .map((association) => {
      if (association.scope !== "targetProfile") {
        return { association, name: association.resource.name };
      }
      const owner = archetypes.find((archetype) =>
        archetype.profiles?.some(
          (profile) => profile.id === association.resource.id
        )
      );
      return {
        association,
        name: owner
          ? t("agentic.skill.targetProfileOption", {
              profile: association.resource.name,
              archetype: owner.name,
            })
          : association.resource.name,
      };
    })
    .sort(
      (a, b) =>
        associationScopeOrder.indexOf(a.association.scope) -
          associationScopeOrder.indexOf(b.association.scope) ||
        a.name.localeCompare(b.name)
    );

/**
 * The attachments of a skill: ordered by type, then by
 * name. A target profile reads "{profile} ({archetype})"; its
 * archetype is found by profile id, and the name stays bare when the
 * archetypes are not known.
 */
export const useSkillAssociationRows = () => {
  const { t } = useTranslation();
  return (associations: SkillAssociation[], archetypes: Archetype[]) =>
    associationRows(t, associations, archetypes);
};

export const getCollectionsContainingSkill = (
  skill: Pick<Skill, "id">,
  collections: SkillCollection[]
): SkillCollection[] =>
  collections.filter((collection) =>
    collection.skills.some((member) => member.id === skill.id)
  );

/** Anchor of the "Used by agents" section on the collection page. */
export const USED_BY_AGENTS_ID = "used-by-agents";

/** The agents that list the collection in their skill collections. */
export const getAgentsUsingCollection = (
  collectionId: EntityId,
  agents: Agent[]
): Agent[] =>
  agents.filter((agent) =>
    (agent.skillCollections ?? []).some((c) => c.id === collectionId)
  );

/** The usage summary's count keys, in origin order. */
const usageScopeKeys: [SkillAssociationScope, string][] = [
  ["agent", "agents"],
  ["archetype", "archetypes"],
  ["targetProfile", "targetProfiles"],
  ["application", "applications"],
];

/** The count keys of the scopes this Hub serves. */
const servedUsageScopeKeys = () => {
  const served = servedAssociationScopes();
  return usageScopeKeys.filter(([scope]) => served.includes(scope));
};

const attachmentParts = (
  t: TFunction,
  associations: SkillAssociation[],
  agentCount?: number
): string[] =>
  servedUsageScopeKeys().flatMap(([scope, key]) => {
    const count =
      scope === "agent" && agentCount != null
        ? agentCount
        : associations.filter((a) => a.scope === scope).length;
    return count > 0 ? [t(`agentic.skill.usageSummary.${key}`, { count })] : [];
  });

/**
 * What a skill is attached to, one count per type, zero types left out:
 * ["2 agents", "1 archetype"]. Collections are not attachments. Only the
 * scopes this Hub serves count. `agentCount`, when given, is the agents'
 * count in place of the `agent` associations, which come from the Agents
 * list and so leave out the Agents it does not show.
 */
export const useSkillAttachmentParts = () => {
  const { t } = useTranslation();
  return (associations: SkillAssociation[], agentCount?: number) =>
    attachmentParts(t, associations, agentCount);
};

/**
 * The usage summary of a skill: its attachments and its skill
 * collections, in origin order (agents, collections, archetypes, target
 * profiles, applications), zero types left out. Undefined when the
 * attachments are unknown; without `collectionCount` (not loaded) the
 * collections are left out.
 */
export const useSkillUsageParts = () => {
  const { t } = useTranslation();
  return (
    { associations }: Pick<Skill, "associations">,
    collectionCount: number | undefined
  ): string[] | undefined => {
    if (associations == null) return undefined;
    const [agents, ...others] = servedUsageScopeKeys().map(([scope, key]) => {
      const count = associations.filter((a) => a.scope === scope).length;
      return count > 0 ? t(`agentic.skill.usageSummary.${key}`, { count }) : "";
    });
    const collections =
      collectionCount != null && collectionCount > 0
        ? t("agentic.skill.usageSummary.collections", {
            count: collectionCount,
          })
        : "";
    return [agents, collections, ...others].filter((part) => part !== "");
  };
};

/**
 * The Agents that name a skill or collection but that the Agents list leaves
 * out (created outside the Hub), by name.
 */
const unlistedNames = (
  agentUses: AgentSkillUse[],
  uses: (agent: AgentSkillUse) => boolean
): string[] =>
  agentUses
    .filter((agent) => !agent.isListed && uses(agent))
    .map(({ name }) => name)
    .sort((a, b) => a.localeCompare(b));

/**
 * What blocks the Skill's delete among the things its page lists: its
 * attachments (`associations`, the listed Agents only) and its collections.
 */
const listedSkillDeleteReason = (
  t: TFunction,
  skill: Skill,
  associations: NonNullable<Skill["associations"]>,
  collections: SkillCollection[]
): string | undefined => {
  const attachments = attachmentParts(t, associations);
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
    const served = servedAssociationScopes();
    const attached = associations.filter((association) =>
      served.includes(association.scope)
    );
    return attached.length === 1
      ? t(`agentic.skill.deleteBlockedAttachedOne.${attached[0].scope}`, {
          attachments,
        })
      : t("agentic.skill.deleteBlockedAttached", { attachments });
  }
  return collectionCount > 0
    ? t("agentic.skill.deleteBlockedCollections", {
        count: collectionCount,
      })
    : undefined;
};

/**
 * Why the Skill cannot be deleted yet, or `undefined` when it can. A Skill
 * attached to something or in a skill collection is in use. The Hub does not
 * check references on delete, so this is the only guard. The attachments are
 * the server's `skill.associations`: when they are missing, usage is
 * unknown. `collections` is undefined while the collections query has not
 * succeeded, and `agentUses` (every Agent, those the Agents list leaves out
 * too) while the unfiltered Agents read has not. Any unknown blocks the
 * delete.
 */
export const useSkillDeleteBlockedReason = () => {
  const { t } = useTranslation();
  return (
    skill: Skill,
    collections: SkillCollection[] | undefined,
    agentUses: AgentSkillUse[] | undefined
  ): string | undefined => {
    const { associations } = skill;
    if (associations == null || collections == null || agentUses == null) {
      return t("agentic.common.usageUnchecked");
    }
    const unlisted = unlistedNames(agentUses, (agent) =>
      agent.skillIds.includes(skill.id)
    );
    const reason = listedSkillDeleteReason(t, skill, associations, collections);
    if (reason == null) {
      return unlisted.length > 0
        ? t("agentic.skill.deleteBlockedUnlisted", {
            count: unlisted.length,
            names: unlisted,
          })
        : undefined;
    }
    // `associations` hold the listed Agents only: name the others too.
    return unlisted.length > 0
      ? t("agentic.skill.deleteBlockedAlsoUnlisted", {
          reason,
          count: unlisted.length,
          names: unlisted,
        })
      : reason;
  };
};

/**
 * Why the skill cannot be edited or deleted here, or `undefined`: the
 * operator reconciles it, or a collection generates it from its image.
 * `collections` names the generating collection when they are known.
 */
export const useSkillReadOnlyReason = () => {
  const { t } = useTranslation();
  return (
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
};

/**
 * Why the skill collection cannot be edited here, or `undefined`: the
 * operator reconciles it, or its skills come from an image.
 */
export const useCollectionEditBlockedReason = () => {
  const { t } = useTranslation();
  return (collection: SkillCollection): string | undefined => {
    if (collection.operatorManaged) {
      return t("agentic.common.managedByKonveyor");
    }
    return collection.image != null
      ? t("agentic.skillCollection.imageEditBlocked", {
          image: collection.image,
        })
      : undefined;
  };
};

/**
 * Why a collection cannot be deleted, or undefined when nothing stops it:
 * agents still use it, those the Agents list leaves out too, or an image
 * collection's skills (the cards it generates, deleted with it) are used by
 * an Agent or named by another collection, which the controller then reads
 * not Ready. The Hub does not check references on delete, so this is the
 * only guard. `agentUses` is undefined while the unfiltered Agents read has
 * not succeeded, and `collections` while the collections read has not.
 */
export const useCollectionDeleteBlockedReason = () => {
  const { t } = useTranslation();
  return (
    collection: SkillCollection,
    agentUses: AgentSkillUse[] | undefined,
    collections: readonly SkillCollection[] | undefined
  ): string | undefined => {
    if (agentUses == null) {
      return t("agentic.common.usageUnchecked");
    }
    const usesCollection = (agent: AgentSkillUse) =>
      agent.collectionIds.includes(collection.id);
    const count = agentUses.filter(
      (agent) => agent.isListed && usesCollection(agent)
    ).length;
    const unlisted = unlistedNames(agentUses, usesCollection);
    if (count > 0) {
      return unlisted.length > 0
        ? t("agentic.skillCollection.deleteBlockedAlsoUnlisted", {
            count,
            names: unlisted,
          })
        : t("agentic.skillCollection.deleteBlocked", { count });
    }
    if (unlisted.length > 0) {
      return t("agentic.skillCollection.deleteBlockedUnlisted", {
        count: unlisted.length,
        names: unlisted,
      });
    }
    // An image collection's skills are the cards it generates.
    if (collection.image == null) return undefined;
    if (collections == null) {
      return t("agentic.common.usageUnchecked");
    }
    const generated = new Set(collection.skills.map(({ id }) => id));
    const usesGenerated = (skills: readonly EntityId[]) =>
      skills.some((id) => generated.has(id));
    const byName = (a: string, b: string) => a.localeCompare(b);
    const agentNames = agentUses
      .filter((agent) => usesGenerated(agent.skillIds))
      .map(({ name }) => name)
      .sort(byName);
    const collectionNames = collections
      .filter(
        (other) =>
          other.id !== collection.id &&
          usesGenerated(other.skills.map(({ id }) => id))
      )
      .map(({ name }) => name)
      .sort(byName);
    if (agentNames.length > 0 && collectionNames.length > 0) {
      return t(
        "agentic.skillCollection.deleteBlockedGeneratedAlsoCollections",
        {
          count: collectionNames.length,
          agents: agentNames,
          collections: collectionNames,
        }
      );
    }
    if (agentNames.length > 0) {
      return t("agentic.skillCollection.deleteBlockedGenerated", {
        count: agentNames.length,
        names: agentNames,
      });
    }
    if (collectionNames.length > 0) {
      return t("agentic.skillCollection.deleteBlockedGeneratedCollections", {
        count: collectionNames.length,
        names: collectionNames,
      });
    }
    return undefined;
  };
};

/** How many Agents name the skill, those the Agents list leaves out too. */
export const countAgentsUsingSkill = (
  skillId: EntityId,
  agentUses: AgentSkillUse[]
): number =>
  agentUses.filter((agent) => agent.skillIds.includes(skillId)).length;

/** How many Agents use the collection, those the Agents list leaves out too. */
export const countAgentsUsingCollection = (
  collectionId: EntityId,
  agentUses: AgentSkillUse[]
): number =>
  agentUses.filter((agent) => agent.collectionIds.includes(collectionId))
    .length;
