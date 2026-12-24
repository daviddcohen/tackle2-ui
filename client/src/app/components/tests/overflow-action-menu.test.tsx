import userEvent from "@testing-library/user-event";

import { render, screen } from "@app/test-config/test-utils";

import { OverflowActionMenu } from "../overflow-action-menu";

describe("OverflowActionMenu", () => {
  it("shows shared items as buttons and the others in the menu", async () => {
    render(
      <OverflowActionMenu
        toggleId="row-actions"
        toggleAriaLabel="Row actions"
        items={[
          { itemKey: "edit", title: "Edit", isShared: true },
          { itemKey: "delete", title: "Delete" },
        ]}
      />
    );
    expect(screen.getByRole("button", { name: "Edit" })).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Row actions" }));
    expect(screen.getByRole("menuitem", { name: "Delete" })).toBeVisible();
  });

  // A dialog the action opens then returns focus to the menu's button.
  it("focuses the menu's button before the chosen action runs", async () => {
    let focused: Element | null = null;
    render(
      <OverflowActionMenu
        toggleId="row-actions"
        toggleAriaLabel="Row actions"
        shouldFocusToggleOnSelect
        items={[
          {
            itemKey: "delete",
            title: "Delete",
            onClick: () => (focused = document.activeElement),
          },
        ]}
      />
    );
    const toggle = screen.getByRole("button", { name: "Row actions" });
    await userEvent.click(toggle);
    await userEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    expect(focused).toBe(toggle);
  });
});
