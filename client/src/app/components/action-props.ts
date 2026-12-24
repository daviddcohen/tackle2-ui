import type { ElementType } from "react";
import type { TooltipProps } from "@patternfly/react-core";

import { disabledMenuItemButton } from "@app/components/disabled-menu-item-button";

interface DisabledActionProps {
  id?: string;
  component?: ElementType;
  isAriaDisabled?: boolean;
  tooltipProps?: { content: string; position?: TooltipProps["position"] };
}

/**
 * Props that disable a menu item and say why. An item of a table's
 * `ActionsColumn` needs a `triggerId`, unique on the page, to show the reason
 * on keyboard focus too (see `disabledMenuItemButton`).
 */
export function disabledActionProps(
  reason?: string,
  position?: TooltipProps["position"],
  triggerId?: string
): DisabledActionProps {
  if (reason == null) return {};
  if (triggerId != null) {
    return {
      isAriaDisabled: true,
      id: triggerId,
      component: disabledMenuItemButton({ reason, position }),
    };
  }
  return {
    isAriaDisabled: true,
    tooltipProps:
      position != null ? { content: reason, position } : { content: reason },
  };
}

/** The same for Delete, which looks dangerous only while it is enabled. */
export function deleteActionProps(
  reason?: string,
  triggerId?: string
): DisabledActionProps & { isDanger: boolean } {
  return {
    isDanger: reason == null,
    ...disabledActionProps(reason, "left", triggerId),
  };
}
