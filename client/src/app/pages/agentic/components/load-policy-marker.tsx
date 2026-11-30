import * as React from "react";
import { useTranslation } from "react-i18next";
import { RhUiThumbtackIcon } from "@patternfly/react-icons";

import { SkillLoadPolicy } from "@app/agentic";

import { LinkLabelItem } from "./detail-section";

/**
 * The marker of a skill label: a pin with "Always followed" for a rule,
 * nothing for a skill agents open when needed (the usual case).
 */
export const useLoadPolicyMarker = () => {
  const { t } = useTranslation();
  return (loadPolicy?: SkillLoadPolicy): LinkLabelItem["marker"] =>
    loadPolicy === "rule"
      ? {
          icon: <RhUiThumbtackIcon />,
          text: t("agentic.skill.loadPolicy.rule"),
        }
      : undefined;
};
