import * as React from "react";
import { useTranslation } from "react-i18next";
import { Label, Tooltip } from "@patternfly/react-core";

/**
 * The organization default Model's "Default" label. It takes focus so
 * keyboard users reach its tooltip, which then describes it. The focusable
 * wrapper holds the tooltip's ref, since Label does not forward one.
 */
export const DefaultModelLabel: React.FC = () => {
  const { t } = useTranslation();
  const triggerRef = React.useRef<HTMLSpanElement>(null);
  return (
    <>
      <span ref={triggerRef} tabIndex={0}>
        <Label variant="outline" isCompact>
          {t("agentic.model.defaultLabel")}
        </Label>
      </span>
      <Tooltip
        content={t("agentic.model.defaultTooltip")}
        aria="describedby"
        triggerRef={triggerRef}
      />
    </>
  );
};
