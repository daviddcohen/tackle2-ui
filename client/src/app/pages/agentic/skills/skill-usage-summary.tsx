import * as React from "react";
import { useTranslation } from "react-i18next";
import { Skeleton } from "@patternfly/react-core";
import textStyles from "@patternfly/react-styles/css/utilities/Text/text";

import { Skill, SkillCollection } from "@app/agentic";
import { EmptyTextMessage } from "@app/components/EmptyTextMessage";
import { LinkTarget } from "@app/hooks/useBreadcrumbs";

import { CountLink } from "../components/count-link";

import {
  getCollectionsContainingSkill,
  useSkillUsageParts,
} from "./skill-usage";

export interface SkillUsageSummaryProps {
  skill: Skill;
  /** Undefined while the collections are unknown (loading or failed). */
  collections: SkillCollection[] | undefined;
  isLoadingCollections: boolean;
  /** The skill page's Usage tab. */
  to: LinkTarget;
}

/**
 * What a skill is used by, one count per type ("2 agents, 1 collection"),
 * linking to its Usage tab. Never "None" while the collections are unknown:
 * a skeleton while they load, "Unavailable" when they or the attachments
 * cannot be read.
 */
export const SkillUsageSummary: React.FC<SkillUsageSummaryProps> = ({
  skill,
  collections,
  isLoadingCollections,
  to,
}) => {
  const { t } = useTranslation();
  const usageParts = useSkillUsageParts()(
    skill,
    collections && getCollectionsContainingSkill(skill, collections).length
  );
  if (usageParts == null) {
    return <EmptyTextMessage message={t("agentic.common.unavailable")} />;
  }
  if (usageParts.length === 0 && isLoadingCollections) {
    return <Skeleton width="6rem" screenreaderText={t("terms.loading")} />;
  }
  if (usageParts.length === 0) {
    return (
      <EmptyTextMessage
        message={
          collections == null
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
