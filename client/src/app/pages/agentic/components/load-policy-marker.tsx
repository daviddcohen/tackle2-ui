import * as React from "react";
import { useTranslation } from "react-i18next";
import { RhUiThumbtackIcon } from "@patternfly/react-icons";

import { SkillLoadPolicy } from "@app/agentic";

import { LinkLabelItem } from "./detail-section";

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
