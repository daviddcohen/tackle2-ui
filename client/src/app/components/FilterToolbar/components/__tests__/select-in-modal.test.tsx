import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Modal, ModalBody } from "@patternfly/react-core";

import { MultiSelect } from "../MultiSelect";
import SimpleSelect from "../SimpleSelect";

const options = [
  { value: "a", label: "Alpha" },
  { value: "b", label: "Beta" },
];

/** Escape closes the menu first, then, with the menu closed, the modal. */
const expectEscapeClosesTheMenuFirst = async (
  select: React.ReactNode,
  openMenu: () => Promise<void>
) => {
  const onClose = jest.fn();
  render(
    <Modal isOpen onClose={onClose} aria-label="Edit">
      <ModalBody>{select}</ModalBody>
    </Modal>
  );
  await openMenu();
  expect(await screen.findByText("Beta")).toBeInTheDocument();
  await userEvent.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByText("Beta")).toBeNull());
  expect(onClose).not.toHaveBeenCalled();

  await userEvent.keyboard("{Escape}");
  expect(onClose).toHaveBeenCalledTimes(1);
};

describe("Escape in a select inside a modal closes only the menu", () => {
  it("MultiSelect, with focus on an option", () =>
    expectEscapeClosesTheMenuFirst(
      <MultiSelect
        toggleId="multi"
        options={options}
        values={[]}
        hasCheckbox
        onSelect={jest.fn()}
        onClear={jest.fn()}
      />,
      async () => {
        await userEvent.click(screen.getByRole("combobox"));
        await userEvent.click(await screen.findByText("Alpha"));
      }
    ));

  it("SimpleSelect, with focus on an option", () =>
    expectEscapeClosesTheMenuFirst(
      <SimpleSelect
        toggleId="simple"
        toggleAriaLabel="Kind"
        options={options}
        onSelect={jest.fn()}
        // The modal takes the focus back from a menu outside it.
        popperProps={{ appendTo: "inline" }}
      />,
      async () => {
        await userEvent.click(screen.getByRole("button", { name: "Kind" }));
        const option = await screen.findByRole("option", { name: "Beta" });
        act(() => option.focus());
        expect(option).toHaveFocus();
      }
    ));
});
