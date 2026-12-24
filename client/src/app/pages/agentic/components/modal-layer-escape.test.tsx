import * as React from "react";
import userEvent from "@testing-library/user-event";
import {
  Button,
  Dropdown,
  DropdownItem,
  DropdownList,
  MenuToggle,
  Modal,
  ModalBody,
  Popover,
} from "@patternfly/react-core";

import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@app/test-config/test-utils";

import { useModalLayerEscape } from "./modal-layer-escape";

const DIALOG_ID = "layer-escape-dialog";
const inDialog = () => document.getElementById(DIALOG_ID) ?? document.body;
/** A modal with a menu that opens inside it and a popover that opens after it. */
const Harness: React.FC<{
  isBusy?: boolean;
  onClose: () => void;
}> = ({ isBusy, onClose }) => {
  const [isMenuOpen, setMenuOpen] = React.useState(false);
  const escape = useModalLayerEscape({ onClose, isBusy });
  return (
    <Modal
      {...escape}
      isOpen
      onClose={onClose}
      id={DIALOG_ID}
      aria-label="Layers"
      variant="small"
    >
      <ModalBody>
        <Dropdown
          isOpen={isMenuOpen}
          onOpenChange={setMenuOpen}
          popperProps={{ appendTo: inDialog }}
          toggle={(ref) => (
            <MenuToggle ref={ref} onClick={() => setMenuOpen(!isMenuOpen)}>
              Actions
            </MenuToggle>
          )}
        >
          <DropdownList>
            <DropdownItem>Act</DropdownItem>
          </DropdownList>
        </Dropdown>
        <Popover aria-label="Help" bodyContent="Some help">
          <Button variant="plain">Help</Button>
        </Popover>
      </ModalBody>
    </Modal>
  );
};

const dialog = () => screen.getByRole("dialog", { name: "Layers" });

describe("useModalLayerEscape", () => {
  it("closes the modal's open menu or popover first, then the modal", async () => {
    const onClose = jest.fn();
    render(<Harness onClose={onClose} />);

    const toggle = within(dialog()).getByRole("button", { name: "Actions" });
    await userEvent.click(toggle);
    expect(screen.getByRole("menuitem", { name: "Act" })).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    expect(toggle).toHaveFocus();
    expect(onClose).not.toHaveBeenCalled();

    await userEvent.click(
      within(dialog()).getByRole("button", { name: "Help" })
    );
    const popover = await screen.findByRole("dialog", { name: "Help" });
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(popover).not.toBeInTheDocument());
    expect(onClose).not.toHaveBeenCalled();

    await userEvent.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("closes the modal while a menu and a popover of the page behind still show", async () => {
    render(
      <>
        <Dropdown
          isOpen
          toggle={(ref) => <MenuToggle ref={ref}>Page actions</MenuToggle>}
        >
          <DropdownList>
            <DropdownItem>Open the modal</DropdownItem>
          </DropdownList>
        </Dropdown>
        <Popover aria-label="Page help" bodyContent="Some help" isVisible>
          <Button>Page help</Button>
        </Popover>
      </>
    );
    const menu = await screen.findByRole("menu");
    const popover = await screen.findByRole("dialog", { name: "Page help" });
    const onClose = jest.fn();
    render(<Harness onClose={onClose} />);
    within(dialog()).getByRole("button", { name: "Actions" }).focus();
    await userEvent.keyboard("{Escape}");
    expect(menu).toBeInTheDocument();
    expect(popover).toBeInTheDocument();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("keeps every Escape in the modal while it is busy", async () => {
    const onClose = jest.fn();
    render(<Harness isBusy onClose={onClose} />);
    const reachedDocument = jest.fn();
    document.addEventListener("keydown", reachedDocument);
    const toggle = within(dialog()).getByRole("button", { name: "Actions" });
    toggle.focus();
    fireEvent.keyDown(toggle, { key: "Escape" });
    document.removeEventListener("keydown", reachedDocument);
    expect(reachedDocument).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });
});
