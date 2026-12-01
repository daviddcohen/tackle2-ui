import * as React from "react";
import { useTranslation } from "react-i18next";
import { Icon, Stack, StackItem, Tooltip } from "@patternfly/react-core";
import { ExclamationTriangleIcon } from "@patternfly/react-icons";
import textStyles from "@patternfly/react-styles/css/utilities/Text/text";

import { Readiness } from "@app/agentic";

/**
 * A list's mark for an object the Hub reports not Ready, as the plans list
 * marks a plan that needs attention: a warning icon after the name whose
 * tooltip says so, then the controller's message when it gives one. The icon
 * is focusable, so keyboard users can open the tooltip, and is joined to the
 * name with a non-breaking space in one nowrap span, so it wraps with the
 * last word. Nothing while the object is Ready or its readiness is unknown.
 */
export const NotReadyMarker: React.FC<{
  /** "This agent is not ready": the detail page's alert title. */
  title: string;
  readiness?: Readiness;
}> = ({ title, readiness }) => {
  const { t } = useTranslation();
  if (readiness?.ready !== false) return null;
  const message = readiness.message;
  return (
    <span className={textStyles.textNowrap}>
      {" "}
      <Tooltip
        position="right"
        content={
          message == null ? (
            title
          ) : (
            <Stack>
              <StackItem>{title}</StackItem>
              <StackItem>{message}</StackItem>
            </Stack>
          )
        }
      >
        <Icon
          status="warning"
          isInline
          role="img"
          aria-label={
            message == null
              ? title
              : t("agentic.common.notReadyLabel", { title, message })
          }
          tabIndex={0}
        >
          <ExclamationTriangleIcon />
        </Icon>
      </Tooltip>
    </span>
  );
};
