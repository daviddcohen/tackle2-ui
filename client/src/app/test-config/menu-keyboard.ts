import { screen } from "@testing-library/react";
import type { UserEvent } from "@testing-library/user-event";

/**
 * Chooses `item` in the menu that `toggle` opens, with the keyboard: Enter
 * on the toggle opens the menu, ArrowDown moves to the item, Enter chooses
 * it.
 */
export const chooseFromMenu = async (
  user: UserEvent,
  toggle: HTMLElement,
  item: string
) => {
  toggle.focus();
  await user.keyboard("{Enter}");
  const target = await screen.findByRole("menuitem", { name: item });
  const itemCount = screen.getAllByRole("menuitem").length;
  for (
    let step = 0;
    step < itemCount && target !== document.activeElement;
    step++
  ) {
    await user.keyboard("{ArrowDown}");
  }
  expect(target).toHaveFocus();
  await user.keyboard("{Enter}");
};
