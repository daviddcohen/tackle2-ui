import * as React from "react";
import { useTranslation } from "react-i18next";
import {
  Divider,
  DividerVariant,
  Dropdown,
  DropdownItem,
  DropdownList,
  MenuToggle,
  MenuToggleElement,
} from "@patternfly/react-core";

import { filterAndAddSeparator } from "@app/utils/grouping";

import { ApplicationActionGroups } from "./use-application-actions";

/**
 * The page header's Actions menu: the same groups as the inventory row
 * kebab, every item in the list. Choosing an item puts focus back on the
 * toggle, so a dialog the item opens returns focus there when it closes.
 */
export const ApplicationActionsDropdown: React.FC<{
  groups: ApplicationActionGroups;
}> = ({ groups }) => {
  const { t } = useTranslation();
  const [isOpen, setIsOpen] = React.useState(false);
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
  return (
    <Dropdown
      isOpen={isOpen}
      onOpenChange={setIsOpen}
      onSelect={() => setIsOpen(false)}
      shouldFocusToggleOnSelect
      popperProps={{ position: "right" }}
      toggle={(toggleRef: React.Ref<MenuToggleElement>) => (
        <MenuToggle
          ref={toggleRef}
          aria-label={t("terms.actions")}
          variant="secondary"
          onClick={() => setIsOpen((open) => !open)}
          isExpanded={isOpen}
        >
          {t("terms.actions")}
        </MenuToggle>
      )}
    >
      <DropdownList>{items}</DropdownList>
    </Dropdown>
  );
};
