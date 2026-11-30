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
import { act, render, screen, waitFor } from "@app/test-config/test-utils";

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

/**
 * A list whose rows open an edit modal from their kebab, and a Create button.
 * `generation` re-renders the rows as new elements; `isLoading` shows the
 * loading state in their place, as a table does while it refetches.
 */
const List: React.FC<{ isLoading?: boolean; generation?: number }> = ({
  isLoading = false,
  generation = 0,
}) => {
  const [editing, setEditing, formKey] = useFormModalState<Row | "new">();
  const row = editing === "new" ? null : editing;
  return (
    <>
      <Button id="create-row" onClick={() => setEditing("new")}>
        Create row
      </Button>
      <Table aria-label="Rows">
        <Tbody>
          {isLoading ? (
            <Tr>
              <Td>Loading</Td>
            </Tr>
          ) : (
            rows.map((item) => (
              <Tr key={`${item.id}-${generation}`} id={`rows-row-${item.id}`}>
                <Td>{item.name}</Td>
                <Td isActionCell>
                  <ActionsColumn
                    items={[{ title: "Edit", onClick: () => setEditing(item) }]}
                    {...rowActionsFocusProps}
                  />
                </Td>
              </Tr>
            ))
          )}
        </Tbody>
      </Table>
      <FormModal
        id="row-form-modal"
        isOpen={editing != null}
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
  it("is named by its title and described by its description", async () => {
    const user = userEvent.setup();
    render(<List />);
    const dialog = await editFromKebab(user, 0);
    expect(dialog).toHaveAccessibleName("Edit Alpha");
    expect(dialog).toHaveAccessibleDescription("Change the row.");
  });

  it("keeps its title and form while it closes", async () => {
    const user = userEvent.setup();
    render(<List />);
    await editFromKebab(user, 0);
    await user.keyboard("{Escape}");
    // The caller already says closed, where its title is "Create row".
    const closing = screen.getByRole("dialog", { hidden: true });
    expect(closing).toHaveAccessibleName("Edit Alpha");
    expect(
      screen.getByRole("textbox", { name: "Name", hidden: true })
    ).toHaveValue("Alpha");
    await waitFor(() => expect(closing).not.toBeInTheDocument());
  });

  it("mounts a fresh form on every opening", async () => {
    const user = userEvent.setup();
    render(<List />);
    await editFromKebab(user, 0);
    const name = screen.getByRole("textbox", { name: "Name" });
    await user.clear(name);
    await user.type(name, "Changed");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    await editFromKebab(user, 0);
    expect(screen.getByRole("textbox", { name: "Name" })).toHaveValue("Alpha");
  });

  it("returns focus to the row kebab it was opened from", async () => {
    const user = userEvent.setup();
    render(<List />);
    await editFromKebab(user, 1);
    await user.keyboard("{Escape}");
    expect(kebabs()[1]).toHaveFocus();
  });

  it("returns focus to the button it was opened from", async () => {
    const user = userEvent.setup();
    render(<List />);
    await user.click(screen.getByRole("button", { name: "Create row" }));
    await screen.findByRole("dialog");
    await user.keyboard("{Escape}");
    expect(screen.getByRole("button", { name: "Create row" })).toHaveFocus();
  });

  it("returns focus to the row's kebab after the rows re-rendered", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<List />);
    await editFromKebab(user, 1);
    const opener = kebabs()[1];
    rerender(<List generation={1} />);
    expect(opener).not.toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(kebabs()[1]).toHaveFocus();
  });

  it("focuses the row's kebab once the rows are back from loading", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<List />);
    await editFromKebab(user, 1);
    rerender(<List isLoading />);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("button", { name: "Kebab toggle" })).toBeNull();

    rerender(<List generation={1} />);
    await waitFor(() => expect(kebabs()[1]).toHaveFocus());
  });

  it("follows the row's kebab when the rows reload after it closed", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<List />);
    await editFromKebab(user, 1);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(kebabs()[1]).toHaveFocus();

    // A refetch that starts after the close replaces the rows.
    rerender(<List isLoading />);
    rerender(<List generation={1} />);
    await waitFor(() => expect(kebabs()[1]).toHaveFocus());
  });

  it("stops following the kebab 10 seconds after it closed", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<List />);
    await editFromKebab(user, 1);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(kebabs()[1]).toHaveFocus();

    const closedAt = Date.now();
    const now = jest.spyOn(Date, "now").mockReturnValue(closedAt + 10_001);
    try {
      // A refetch long after the close replaces the rows.
      rerender(<List isLoading />);
      rerender(<List generation={1} />);
      await act(() => Promise.resolve());
      expect(document.body).toHaveFocus();
    } finally {
      now.mockRestore();
    }
  });

  it("stops following the kebab once the user moves focus", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<List />);
    await editFromKebab(user, 1);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const create = screen.getByRole("button", { name: "Create row" });
    create.focus();

    rerender(<List isLoading />);
    rerender(<List generation={1} />);
    await act(() => Promise.resolve());
    expect(create).toHaveFocus();
  });

  it("leaves focus alone when the user moved it before the rows were back", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<List />);
    await editFromKebab(user, 1);
    rerender(<List isLoading />);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const create = screen.getByRole("button", { name: "Create row" });
    create.focus();

    rerender(<List generation={1} />);
    // Mutation observers run as microtasks: let them run.
    await act(() => Promise.resolve());
    expect(kebabs()).toHaveLength(2);
    expect(create).toHaveFocus();
  });
});
