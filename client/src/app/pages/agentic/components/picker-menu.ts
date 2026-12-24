import { PopperOptions } from "@patternfly/react-core";
import modalStyles from "@patternfly/react-styles/css/components/ModalBox/modal-box";

import { EntityId, EntityRef, IdRefChanges } from "@app/agentic";
import { FilterSelectOptionProps } from "@app/components/FilterToolbar/FilterToolbar";

/**
 * Where a menu in a dialog opens: in the focus trap around the top modal, as in
 * PatternFly's "Modal with dropdown". On `document.body`, the default, a mouse
 * pick is a click outside the modal and ends the trap, and the arrow keys
 * cannot move into the menu of a SimpleSelect.
 */
export const inOpenModal = () =>
  [...document.querySelectorAll(`.${modalStyles.modalBox}`)].at(-1)
    ?.parentElement ?? document.body;

export const PICKER_MENU_HEIGHT = "16rem";
export const PICKER_MENU_POPPER: PopperOptions = {
  width: "trigger",
  enableFlip: true,
  appendTo: inOpenModal,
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
