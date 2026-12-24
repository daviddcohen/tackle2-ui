import { useTranslation } from "react-i18next";

import { Agent } from "@app/agentic";

/** "2 skills", "1 collection" or "4 skills, 1 collection"; undefined for none. */
export const useAgentSkillsSummary = () => {
  const { t } = useTranslation();
  return ({
    skills,
    skillCollections,
  }: Pick<Agent, "skills" | "skillCollections">): string | undefined => {
    const skillCount = skills.length;
    const collectionCount = skillCollections?.length ?? 0;
    const skillsText =
      skillCount > 0
        ? t("agentic.agent.skillsSummary.skills", { count: skillCount })
        : undefined;
    const collectionsText =
      collectionCount > 0
        ? t("agentic.agent.skillsSummary.collections", {
            count: collectionCount,
          })
        : undefined;
    return skillsText != null && collectionsText != null
      ? t("agentic.agent.skillsSummary.both", {
          skills: skillsText,
          collections: collectionsText,
        })
      : (skillsText ?? collectionsText);
  };
};
