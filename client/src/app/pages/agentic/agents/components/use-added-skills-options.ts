import * as React from "react";
import { TFunction } from "i18next";
import { useTranslation } from "react-i18next";

import { Agent, EntityId, Skill, SkillCollection } from "@app/agentic";
import { FilterSelectOptionProps } from "@app/components/FilterToolbar/FilterToolbar";
import { useFetchSkillCollections, useFetchSkills } from "@app/queries/agentic";

/**
 * Why each skill the agent already has is not offered again: its own
 * skills, then the skills of its skill collections. Unknown collections
 * (not loaded) add nothing; the controller ignores a skill reached twice.
 */
export const includedSkillReasons = (
  agent: Agent,
  collections: SkillCollection[],
  t: TFunction
) => {
  const reasons = new Map<EntityId, string>();
  agent.skills.forEach((skill) =>
    reasons.set(skill.id, t("agentic.agent.testSkillIncludedDirect"))
  );
  (agent.skillCollections ?? []).forEach((ref) => {
    const collection = collections.find((c) => c.id === ref.id);
    collection?.skills.forEach((skill) => {
      if (!reasons.has(skill.id)) {
        reasons.set(
          skill.id,
          t("agentic.agent.testSkillIncludedCollection", {
            collection: collection.name,
          })
        );
      }
    });
  });
  return reasons;
};

/**
 * The Added skills choices of a test run of `agent` (undefined until one is
 * chosen): every skill by name, with the ones the agent already has disabled
 * and saying why. `targetSkill`, the skill the test started from, is known
 * already, so it stays offered (and its chip keeps its name) while the
 * others load or when they fail to load. With `enabled` off the skills are
 * not read (the field is not shown); the skill collections are read either
 * way, since they also say which agents already include `targetSkill`.
 */
export const useAddedSkillsOptions = (
  agent: Agent | undefined,
  targetSkill: Skill | undefined,
  { enabled }: { enabled: boolean }
) => {
  const { t } = useTranslation();
  const {
    skills,
    isLoading: isLoadingSkills,
    fetchError: skillsError,
  } = useFetchSkills({ enabled });
  const {
    skillCollections,
    isLoading: isLoadingCollections,
    fetchError: collectionsError,
  } = useFetchSkillCollections();
  // A failed collections read falls back to the agent's own skills.
  const knownCollections = React.useMemo(
    () => (collectionsError == null ? skillCollections : []),
    [collectionsError, skillCollections]
  );
  const includedReasons = React.useMemo(
    () =>
      agent != null
        ? includedSkillReasons(agent, knownCollections, t)
        : new Map<EntityId, string>(),
    [agent, knownCollections, t]
  );

  const isUnavailable = skillsError != null;
  const isLoading = isLoadingSkills || isLoadingCollections;
  const offeredSkills = React.useMemo(() => {
    if (isUnavailable) return targetSkill != null ? [targetSkill] : [];
    if (targetSkill != null && !skills.some((s) => s.id === targetSkill.id)) {
      return [...skills, targetSkill];
    }
    return skills;
  }, [isUnavailable, skills, targetSkill]);
  const hasNoSkills =
    !isLoading && !isUnavailable && offeredSkills.length === 0;

  // What can be sent: offered skills the agent does not have yet.
  const isSelectable = React.useCallback(
    (skillId: EntityId) =>
      offeredSkills.some((skill) => skill.id === skillId) &&
      !includedReasons.has(skillId),
    [offeredSkills, includedReasons]
  );

  const options = React.useMemo<FilterSelectOptionProps[]>(
    () =>
      [...offeredSkills]
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((skill) => {
          const includedReason = includedReasons.get(skill.id);
          if (includedReason != null) {
            return {
              value: skill.id,
              label: skill.name,
              optionProps: {
                isAriaDisabled: true,
                // With checkboxes the menuitem role is on the list item, and
                // PF marks only the inner checkbox.
                "aria-disabled": true,
                description: includedReason,
              },
            };
          }
          // How agents use it comes first, as in Manage skills: an "Always
          // followed" skill lands in every prompt of the test.
          const policy = t(
            `agentic.skill.loadPolicy.${skill.loadPolicy ?? "skill"}`
          );
          return {
            value: skill.id,
            label: skill.name,
            optionProps: {
              description: skill.description
                ? t("agentic.skill.manageSkills.optionDescription", {
                    policy,
                    description: skill.description,
                  })
                : policy,
            },
          };
        }),
    [offeredSkills, includedReasons, t]
  );

  return {
    options,
    isSelectable,
    /** Why each skill of the agent is not offered, by skill id. */
    includedReasons,
    /** The collections whose skills count as the agent's. */
    knownCollections,
    isLoading,
    isUnavailable,
    hasNoSkills,
    /** The collections failed to load, so their skills are not marked. */
    isCollectionsUnavailable: collectionsError != null,
  };
};
