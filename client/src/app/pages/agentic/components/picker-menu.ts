import { PopperOptions } from "@patternfly/react-core";

import { EntityId, EntityRef, IdRefChanges } from "@app/agentic";
import { FilterSelectOptionProps } from "@app/components/FilterToolbar/FilterToolbar";

export const PICKER_MENU_HEIGHT = "16rem";
export const PICKER_MENU_POPPER: PopperOptions = {
  width: "trigger",
  enableFlip: true,
};

/**
 * Adds the saved references that the options lack, so that the field shows
 * which reference is broken.
 */
export const withSavedOptions = (
  options: FilterSelectOptionProps[],
  saved: readonly EntityRef[]
): FilterSelectOptionProps[] => [
  ...saved
    .filter(({ id }) => !options.some(({ value }) => value === id))
    .map(({ id, name }) => ({ value: id, label: name })),
  ...options,
];

export const changesOf = (
  initial: EntityId[],
  selected: EntityId[]
): IdRefChanges => ({
  add: selected.filter((id) => !initial.includes(id)).map((id) => ({ id })),
  remove: initial.filter((id) => !selected.includes(id)).map((id) => ({ id })),
});
