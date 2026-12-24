import * as React from "react";
import { TFunction } from "i18next";
import { useTranslation } from "react-i18next";

import { Agent, EntityId, Skill, SkillCollection } from "@app/agentic";
import { FilterSelectOptionProps } from "@app/components/FilterToolbar/FilterToolbar";
import { useFetchSkillCollections, useFetchSkills } from "@app/queries/agentic";
import { universalComparator } from "@app/utils/utils";

/**
 * The skills the agent already has, each with the reason not to offer it.
 * A collection that is not loaded adds none: the controller ignores a skill
 * that a run gets twice.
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
 * The Added skills choices of a test run. `targetSkill`, the skill the test
 * started from, is offered also while the others load or cannot be read.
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
  } = useFetchSkillCollections({ enabled });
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

  const isSelectable = React.useCallback(
    (skillId: EntityId) =>
      offeredSkills.some((skill) => skill.id === skillId) &&
      !includedReasons.has(skillId),
    [offeredSkills, includedReasons]
  );

  const options = React.useMemo<FilterSelectOptionProps[]>(
    () =>
      [...offeredSkills]
        .sort((a, b) => universalComparator(a.name, b.name))
        .map((skill) => {
          const includedReason = includedReasons.get(skill.id);
          if (includedReason != null) {
            return {
              value: skill.id,
              label: skill.name,
              optionProps: {
                isAriaDisabled: true,
                // PatternFly marks only the checkbox inside the menu item.
                "aria-disabled": true,
                description: includedReason,
              },
            };
          }
          const policy = t(
            `agentic.skill.loadPolicy.${skill.loadPolicy ?? "skill"}`,
            { defaultValue: skill.loadPolicy }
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
    knownCollections,
    isLoading,
    isUnavailable,
    hasNoSkills,
  };
};
