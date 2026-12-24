import * as React from "react";
import { useTranslation } from "react-i18next";
import { Divider, DividerVariant, DropdownItem } from "@patternfly/react-core";

import { HeaderActionsMenu } from "@app/components/entity-detail/entity-detail";
import { filterAndAddSeparator } from "@app/utils/grouping";

import { ApplicationActionGroups } from "./use-application-actions";

export const ApplicationActionsDropdown: React.FC<{
  groups: ApplicationActionGroups;
}> = ({ groups }) => {
  const { t } = useTranslation();
  const items = filterAndAddSeparator(
    (index) => (
      <Divider key={`separator-${index}`} component={DividerVariant.li} />
    ),
    groups.map((group) =>
      group.map(
        (action) =>
          action && (
            <DropdownItem
              key={action.itemKey}
              onClick={action.onClick}
              isDisabled={action.isDisabled}
              isAriaDisabled={action.isAriaDisabled}
              isDanger={action.isDanger}
              tooltipProps={action.tooltipProps}
            >
              {action.title}
            </DropdownItem>
          )
      )
    )
  );
  if (items.length === 0) return null;
  return (
    <HeaderActionsMenu label={t("terms.actions")}>{items}</HeaderActionsMenu>
  );
};
