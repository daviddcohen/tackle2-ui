import * as React from "react";
import {
  FormHelperText,
  HelperText,
  HelperTextItem,
} from "@patternfly/react-core";

import {
  MultiSelect,
  MultiSelectProps,
} from "@app/components/FilterToolbar/components/MultiSelect";

import { PICKER_MENU_HEIGHT, PICKER_MENU_POPPER } from "./picker-menu";

export interface PickerMultiSelectProps extends Pick<
  MultiSelectProps,
  | "toggleId"
  | "toggleAriaLabel"
  | "toggleStatus"
  | "inputAriaDescribedBy"
  | "options"
  | "isDisabled"
  | "hasBadge"
  | "lockedValues"
  | "maxExpandedChips"
> {
  label: string;
  placeholder: string;
  value: string[];
  onChange: (value: string[]) => void;
  /** Says that the options could not be read. The picker cannot change then. */
  unavailableText?: string;
}

export const PickerMultiSelect: React.FC<PickerMultiSelectProps> = ({
  label,
  placeholder,
  value,
  onChange,
  isDisabled: isDisabledByCaller,
  lockedValues = [],
  unavailableText,
  inputAriaDescribedBy,
  ...props
}) => {
  const isUnavailable = unavailableText != null;
  const isDisabled = isDisabledByCaller || isUnavailable;
  const unavailableId = `${props.toggleId}-unavailable`;
  return (
    <>
      <MultiSelect
        toggleAriaLabel={placeholder}
        ariaLabel={label}
        inputAriaLabel={label}
        placeholderText={placeholder}
        maxMenuHeight={PICKER_MENU_HEIGHT}
        popperProps={PICKER_MENU_POPPER}
        hasCheckbox
        hasBadge
        hasChips
        {...props}
        toggleStatus={isUnavailable ? "danger" : props.toggleStatus}
        inputAriaDescribedBy={
          [inputAriaDescribedBy, isUnavailable && unavailableId]
            .filter(Boolean)
            .join(" ") || undefined
        }
        values={value}
        isDisabled={isDisabled}
        lockedValues={lockedValues}
        onSelect={(selection) => {
          if (!selection || isDisabled || lockedValues.includes(selection)) {
            return;
          }
          onChange(
            value.includes(selection)
              ? value.filter((id) => id !== selection)
              : [...value, selection]
          );
        }}
        onClear={() => {
          if (isDisabled) return;
          onChange(value.filter((id) => lockedValues.includes(id)));
        }}
      />
      {isUnavailable && (
        <FormHelperText id={unavailableId}>
          <HelperText>
            <HelperTextItem variant="error">{unavailableText}</HelperTextItem>
          </HelperText>
        </FormHelperText>
      )}
    </>
  );
};
