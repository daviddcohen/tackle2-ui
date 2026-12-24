import userEvent from "@testing-library/user-event";

import { render, screen } from "@app/test-config/test-utils";

import { ToolbarBulkSelector } from "../ToolbarBulkSelector";

const onSelectAll = jest.fn();
const renderSelector = (page: number, selected = 0) =>
  render(
    <>
      <div data-testid="host" />
      <ToolbarBulkSelector
        areAllSelected={selected > 0}
        itemCounts={{ selected, page, totalItems: 12 }}
        onSelectNone={jest.fn()}
        onSelectCurrentPage={jest.fn()}
        onSelectAll={onSelectAll}
        popperProps={{ appendTo: () => screen.getByTestId("host") }}
      />
    </>
  );
const toggle = () =>
  screen.getByRole("button", { name: "actions.selectionOptions" });

describe("ToolbarBulkSelector", () => {
  it("disables the page checkbox, not the menu, when no row can be selected", () => {
    renderSelector(0, 12);
    expect(screen.getByRole("checkbox")).toBeDisabled();
    expect(screen.getByRole("checkbox")).not.toBeChecked();
    expect(toggle()).toBeEnabled();
  });

  it("opens its menu where appendTo says, and takes focus back after a choice", async () => {
    renderSelector(3);
    await userEvent.click(toggle());
    const selectAll = screen.getByRole("menuitem", { name: /selectAll/ });
    expect(screen.getByTestId("host")).toContainElement(selectAll);
    await userEvent.click(selectAll);
    expect(onSelectAll).toHaveBeenCalledTimes(1);
    expect(toggle()).toHaveFocus();
  });
});
