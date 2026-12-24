import * as React from "react";
import { useTranslation } from "react-i18next";
import { Label, Tooltip } from "@patternfly/react-core";

/** The label takes focus so that keyboard users reach its tooltip. */
export const DefaultModelLabel: React.FC = () => {
  const { t } = useTranslation();
  return (
    <Tooltip content={t("agentic.model.defaultTooltip")} aria="describedby">
      <Label variant="outline" isCompact tabIndex={0}>
        {t("agentic.model.defaultLabel")}
      </Label>
    </Tooltip>
  );
};
