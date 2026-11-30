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
 * Spread into a row kebab or detail Actions menu item: aria-disabled with
 * `reason` as its tooltip when a reason is given, enabled otherwise. A row
 * kebab's Delete passes `position: "left"` so the tooltip does not cover
 * Edit.
 *
 * Pass `triggerId` for an item of a PatternFly table `ActionsColumn` (a row
 * kebab): that column puts `tooltipProps` around the whole list item, which
 * never takes focus, so the reason would show on hover only and never be read
 * out. With an id the item renders `disabledMenuItemButton` instead, which
 * shows the same tooltip on hover and keyboard focus and carries the reason as
 * its accessible description. The id must be unique on the page, such as
 * `{tableName}-row-{id}-{action}`. Detail page Actions menus (PF `Dropdown`)
 * bind `tooltipProps` to the item's button already and pass no id.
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

/**
 * Spread into a row kebab's Delete: disabled with `reason` as its tooltip on
 * the left, and danger only while it is enabled. Callers pass
 * the managed reason first, then the usage blocker
 * (`managedReason ?? usageReason`). `triggerId`: see `disabledActionProps`.
 */
export function deleteActionProps(
  reason?: string,
  triggerId?: string
): DisabledActionProps & { isDanger: boolean } {
  return {
    isDanger: reason == null,
    ...disabledActionProps(reason, "left", triggerId),
  };
}

/**
 * `disabledActionProps` for an Edit or Delete action of an operator-managed
 * object: disabled with `tooltip` saying why. Domain objects pass their
 * `operatorManaged` flag.
 */
export function managedActionProps(
  isManaged: boolean | undefined,
  tooltip: string,
  position?: TooltipProps["position"],
  triggerId?: string
): DisabledActionProps {
  return disabledActionProps(
    isManaged ? tooltip : undefined,
    position,
    triggerId
  );
}
