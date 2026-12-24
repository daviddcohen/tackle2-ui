import * as React from "react";
import { useTranslation } from "react-i18next";
import { generatePath } from "react-router";
import { Button, Skeleton } from "@patternfly/react-core";

import { DevPaths } from "@app/Paths";
import type { AttachedSkill } from "@app/agentic";
import { EmptyTextMessage } from "@app/components/EmptyTextMessage";
import { universalComparator } from "@app/utils/utils";

import { LinkLabels } from "./detail-section";
import { useLoadPolicyMarker } from "./load-policy-marker";
import { ManageSkillsTarget } from "./manage-skills-modal";

export interface AttachedSkillLabelsProps {
  attached: AttachedSkill[];
  "aria-label": string;
  isLoading?: boolean;
  isError?: boolean;
}

export const AttachedSkillLabels: React.FC<AttachedSkillLabelsProps> = ({
  attached,
  "aria-label": ariaLabel,
  isLoading,
  isError,
}) => {
  const { t } = useTranslation();
  const markerOf = useLoadPolicyMarker();
  if (isError)
    return <EmptyTextMessage message={t("agentic.common.unavailable")} />;
  if (isLoading)
    return (
      <Skeleton
        width="40%"
        screenreaderText={t("agentic.plan.loadingSkillsShort")}
      />
    );
  if (attached.length === 0)
    return <EmptyTextMessage message={t("terms.none")} />;
  return (
    <LinkLabels
      aria-label={ariaLabel}
      items={[...attached]
        .sort((a, b) => universalComparator(a.skill.name, b.skill.name))
        .map(({ skill, loadPolicy }) => ({
          id: skill.id,
          name: skill.name,
          marker: markerOf(loadPolicy),
          to: generatePath(DevPaths.skillDetails, { skillId: skill.id }),
        }))}
    />
  );
};

export const ManageSkillsButton: React.FC<{
  target: ManageSkillsTarget;
  onClick: () => void;
}> = ({ target, onClick }) => {
  const { t } = useTranslation();
  return (
    <Button
      variant="link"
      isInline
      aria-label={t("agentic.skill.manageSkills.titleFor", {
        name: target.name,
      })}
      onClick={onClick}
    >
      {t("agentic.skill.manageSkills.title")}
    </Button>
  );
};
