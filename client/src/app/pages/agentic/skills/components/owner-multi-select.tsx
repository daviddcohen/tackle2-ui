import * as React from "react";
import { useTranslation } from "react-i18next";
import {
  FormHelperText,
  HelperText,
  HelperTextItem,
} from "@patternfly/react-core";

import {
  PickerMultiSelect,
  PickerMultiSelectProps,
} from "@app/pages/agentic/components/picker-multi-select";

interface OwnerMultiSelectProps extends Pick<
  PickerMultiSelectProps,
  | "toggleId"
  | "label"
  | "placeholder"
  | "options"
  | "value"
  | "onChange"
  | "lockedValues"
  | "maxExpandedChips"
> {
  isLoading: boolean;
  isUnavailable: boolean;
  canManage: boolean;
  helperText: { unavailable: string; editable?: string; readOnly: string };
  /** Why some picks are locked: their chips have no remove button to say it. */
  lockedHelpers: string[];
}

/**
 * Picks the agents, skill collections and other owners that the save of a skill
 * or a collection writes to.
 */
export const OwnerMultiSelect: React.FC<OwnerMultiSelectProps> = ({
  isLoading,
  isUnavailable,
  canManage,
  helperText,
  lockedHelpers,
  ...picker
}) => {
  const { t } = useTranslation();
  const helperId = `${picker.toggleId}-input-helper`;
  const helper = isLoading
    ? t("message.loadingTripleDot")
    : canManage
      ? helperText.editable
      : helperText.readOnly;
  return (
    <>
      <PickerMultiSelect
        {...picker}
        inputAriaDescribedBy={helperId}
        isDisabled={isLoading || isUnavailable || !canManage}
        toggleStatus={isUnavailable ? "danger" : undefined}
      />
      <FormHelperText id={helperId}>
        <HelperText>
          {isUnavailable ? (
            <HelperTextItem variant="error">
              {helperText.unavailable}
            </HelperTextItem>
          ) : (
            helper != null && <HelperTextItem>{helper}</HelperTextItem>
          )}
          {canManage &&
            lockedHelpers.map((line) => (
              <HelperTextItem key={line}>{line}</HelperTextItem>
            ))}
        </HelperText>
      </FormHelperText>
    </>
  );
};
