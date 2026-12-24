import * as React from "react";
import { useTranslation } from "react-i18next";
import { To } from "react-router";
import { Skeleton } from "@patternfly/react-core";
import textStyles from "@patternfly/react-styles/css/utilities/Text/text";

import { AgentUse, Skill, SkillCollection } from "@app/agentic";
import { EmptyTextMessage } from "@app/components/EmptyTextMessage";

import { CountLink } from "../components/count-link";

import {
  attachedTypes,
  getCollectionsContainingSkill,
  ownerCounts,
} from "./skill-usage";

export interface SkillUsageSummaryProps {
  skill: Skill;
  /** `collections` and `agentUses` are undefined while loading or after a failure. */
  collections: SkillCollection[] | undefined;
  isLoadingCollections: boolean;
  agentUses: AgentUse[] | undefined;
  isLoadingAgentUses: boolean;
  to: To;
}

/**
 * What uses a skill, one count per type. It never says "None" while part of
 * the usage is unknown.
 */
export const SkillUsageSummary: React.FC<SkillUsageSummaryProps> = ({
  skill,
  collections,
  isLoadingCollections,
  agentUses,
  isLoadingAgentUses,
  to,
}) => {
  const { t } = useTranslation();
  if (skill.associations == null) {
    return <EmptyTextMessage message={t("agentic.common.unavailable")} />;
  }
  const usageParts = ownerCounts(t, [
    ...attachedTypes(skill, agentUses),
    ...getCollectionsContainingSkill(skill, collections ?? []).map(
      () => "skillCollection" as const
    ),
  ]);
  if (usageParts.length === 0 && (isLoadingCollections || isLoadingAgentUses)) {
    return <Skeleton width="6rem" screenreaderText={t("terms.loading")} />;
  }
  if (usageParts.length === 0) {
    return (
      <EmptyTextMessage
        message={
          collections == null || agentUses == null
            ? t("agentic.common.unavailable")
            : t("terms.none")
        }
      />
    );
  }
  return (
    <CountLink canWrap to={to}>
      {/* Wraps between counts, never inside one. */}
      {usageParts.map((part, index) => (
        <React.Fragment key={part}>
          {index > 0 && ", "}
          <span className={textStyles.textNowrap}>{part}</span>
        </React.Fragment>
      ))}
    </CountLink>
  );
};
