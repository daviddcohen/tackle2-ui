import { FilterSelectOptionProps } from "../FilterToolbar";

const NO_RESULTS = "no-results";

export const getDisplayValue = (
  value: string,
  options: FilterSelectOptionProps[]
) => {
  const option = options.find((option) => option.value === value);
  return toDisplayValue(option);
};

export const toDisplayValue = (option?: FilterSelectOptionProps) => {
  return option?.label ?? option?.value ?? "";
};

export const toChipDisplayValue = (option?: FilterSelectOptionProps) => {
  return option?.chipLabel ?? toDisplayValue(option);
};

export const getDisplayValueForChip = (
  value: string,
  options: FilterSelectOptionProps[]
) => {
  const option = options.find((option) => option.value === value);
  return toChipDisplayValue(option);
};

export const noResultsId = (idPrefix: string) => `${idPrefix}-${NO_RESULTS}`;

export const getStableIndex = (
  value: unknown,
  options: FilterSelectOptionProps[]
) => {
  return options.findIndex((option) => option.value === value);
};

/**
 * Stops the Escape that closes an open select. A PatternFly Modal closes on
 * every Escape that reaches `document.body`, and the Select closes its menu
 * only at `window`, so the whole form would close first. Call it from
 * `onKeyDownCapture`; when it returns true, close the menu.
 */
export const claimEscapeForOpenMenu = (
  event: React.KeyboardEvent<HTMLElement>,
  isOpen: boolean
) => {
  if (event.key !== "Escape" || !isOpen) {
    return false;
  }
  event.preventDefault();
  event.stopPropagation();
  return true;
};
