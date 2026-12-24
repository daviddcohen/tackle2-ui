import * as React from "react";
import userEvent from "@testing-library/user-event";
import {
  Button,
  ModalBody,
  ModalFooter,
  TextInput,
} from "@patternfly/react-core";
import { ActionsColumn, Table, Tbody, Td, Tr } from "@patternfly/react-table";

import { useFormModalState } from "@app/hooks/useFormModalState";
import { chooseFromMenu } from "@app/test-config/menu-keyboard";
import { render, screen, waitFor } from "@app/test-config/test-utils";

import { FormModal } from "./form-modal";
import { rowActionsFocusProps } from "./menu-return-focus";

interface Row {
  id: string;
  name: string;
}

const rows: Row[] = [
  { id: "1", name: "Alpha" },
  { id: "2", name: "Beta" },
];

/** A list whose rows open an edit modal from their kebab. */
const List: React.FC = () => {
  const [row, setEditing, formKey] = useFormModalState<Row>();
  return (
    <>
      <Table aria-label="Rows">
        <Tbody>
          {rows.map((item) => (
            <Tr key={item.id}>
              <Td>{item.name}</Td>
              <Td isActionCell>
                <ActionsColumn
                  items={[{ title: "Edit", onClick: () => setEditing(item) }]}
                  {...rowActionsFocusProps}
                />
              </Td>
            </Tr>
          ))}
        </Tbody>
      </Table>
      <FormModal
        id="row-form-modal"
        isOpen={row != null}
        formKey={formKey}
        title={row != null ? `Edit ${row.name}` : "Create row"}
        description={row != null ? "Change the row." : "Add a row."}
        onClose={() => setEditing(null)}
      >
        <ModalBody>
          <TextInput aria-label="Name" defaultValue={row?.name ?? ""} />
        </ModalBody>
        <ModalFooter>
          <Button variant="link" onClick={() => setEditing(null)}>
            Cancel
          </Button>
        </ModalFooter>
      </FormModal>
    </>
  );
};

// Hidden too: an open modal hides the page from the accessibility tree.
const kebabs = () =>
  screen.getAllByRole("button", { name: "Kebab toggle", hidden: true });

/** Opens the row's Edit modal with the keyboard. */
const editFromKebab = async (
  user: ReturnType<typeof userEvent.setup>,
  index: number
) => {
  await chooseFromMenu(user, kebabs()[index], "Edit");
  return screen.findByRole("dialog");
};

describe("FormModal", () => {
  // A closed modal is gone after 300 ms, which a slow machine needs for a few
  // steps of a test. On fake timers it stays until the test lets time pass.
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });
  const setUpUser = () =>
    userEvent.setup({ advanceTimers: jest.advanceTimersByTime });

  it("starts with a fresh form when it is opened again", async () => {
    const user = setUpUser();
    render(<List />);
    const dialog = await editFromKebab(user, 0);
    expect(dialog).toHaveAccessibleName("Edit Alpha");
    expect(dialog).toHaveAccessibleDescription("Change the row.");
    const name = screen.getByRole("textbox", { name: "Name" });
    await user.clear(name);
    await user.type(name, "Changed");
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    // The first dialog is still fading out.
    await editFromKebab(user, 0);
    expect(screen.getByRole("textbox", { name: "Name" })).toHaveValue("Alpha");
  });

  it("keeps its title and form while it closes, and returns focus", async () => {
    const user = setUpUser();
    render(<List />);
    await editFromKebab(user, 1);
    await user.keyboard("{Escape}");
    // The page's own title is already "Create row".
    const closing = screen.getByRole("dialog", { hidden: true });
    expect(closing).toHaveAccessibleName("Edit Beta");
    expect(
      screen.getByRole("textbox", { name: "Name", hidden: true })
    ).toHaveValue("Beta");
    await waitFor(() => expect(closing).not.toBeInTheDocument());
    expect(kebabs()[1]).toHaveFocus();
  });
});
