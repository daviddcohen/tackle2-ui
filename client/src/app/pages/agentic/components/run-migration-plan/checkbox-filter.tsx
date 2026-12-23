import * as React from "react";
import {
  Badge,
  MenuToggle,
  Select,
  SelectList,
  SelectOption,
} from "@patternfly/react-core";

import { FilterSelectOptionProps } from "@app/components/FilterToolbar";

import { MENU_HEIGHT, inRunDialog } from "./run-dialog-elements";

/** A filter of the dialog's table, with a badge for how many are chosen. */
export const CheckboxFilter: React.FC<{
  label: string;
  options: FilterSelectOptionProps[];
  selected: string[];
  onChange: (selected: string[]) => void;
}> = ({ label, options, selected, onChange }) => {
  const [isOpen, setIsOpen] = React.useState(false);
  return (
    <Select
      role="menu"
      isOpen={isOpen}
      onOpenChange={setIsOpen}
      selected={selected}
      onSelect={(_event, value) =>
        onChange(
          selected.includes(String(value))
            ? selected.filter((other) => other !== value)
            : [...selected, String(value)]
        )
      }
      maxMenuHeight={MENU_HEIGHT}
      popperProps={{ appendTo: inRunDialog, preventOverflow: true }}
      toggle={(toggleRef) => (
        <MenuToggle
          ref={toggleRef}
          aria-haspopup="menu"
          onClick={() => setIsOpen(!isOpen)}
          isExpanded={isOpen}
          badge={selected.length > 0 && <Badge isRead>{selected.length}</Badge>}
        >
          {label}
        </MenuToggle>
      )}
    >
      <SelectList aria-label={label}>
        {options.map((option) => (
          <SelectOption
            key={option.value}
            hasCheckbox
            value={option.value}
            isSelected={selected.includes(option.value)}
          >
            {option.label}
          </SelectOption>
        ))}
      </SelectList>
    </Select>
  );
};
