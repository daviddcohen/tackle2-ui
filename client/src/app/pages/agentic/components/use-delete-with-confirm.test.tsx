import * as React from "react";
import userEvent from "@testing-library/user-event";
import { AxiosError, AxiosResponse } from "axios";
import { Button } from "@patternfly/react-core";
import { ActionsColumn, Table, Tbody, Td, Tr } from "@patternfly/react-table";

import { EntityId } from "@app/agentic";
import { NotificationsContext } from "@app/components/NotificationsContext";
import { chooseFromMenu } from "@app/test-config/menu-keyboard";
import {
  createMockNotifications,
  render,
  screen,
  waitFor,
  within,
} from "@app/test-config/test-utils";

import { rowActionsFocusProps } from "./menu-return-focus";
import {
  DeleteMutationHook,
  useDeleteWithConfirm,
} from "./use-delete-with-confirm";

interface Row {
  id: EntityId;
  name: string;
}

const rows: Row[] = [
  { id: "1", name: "Alpha" },
  { id: "2", name: "Beta" },
];

/** What the next delete answers and when, and the ids deleted so far. */
let outcome: "ok" | AxiosError = "ok";
let answered = Promise.resolve();
let deleted: EntityId[] = [];
const useFakeDelete: DeleteMutationHook = (onSuccess, onError) => ({
  isPending: false,
  mutate: (id) => {
    deleted.push(id);
    void answered.then(() =>
      outcome === "ok" ? onSuccess() : onError(outcome)
    );
  },
});

const conflict = (message: string) =>
  new AxiosError("Request failed", "ERR_BAD_REQUEST", undefined, undefined, {
    status: 409,
    data: { message },
  } as AxiosResponse);

/** A list whose row kebabs delete the row. */
const List: React.FC<{ onDeleted?: () => void; canCreate?: boolean }> = ({
  onDeleted,
  canCreate = true,
}) => {
  const createRef = React.useRef<HTMLButtonElement>(null);
  const { requestDelete, deleteDialog } = useDeleteWithConfirm<Row>({
    useDeleteMutation: useFakeDelete,
    title: "Delete row?",
    message: (row) => `Delete ${row.name}?`,
    deletedMessage: "Row deleted",
    onDeleted,
    focusAfterDelete: createRef,
  });
  return (
    <main>
      <h1>Rows</h1>
      {canCreate && <Button ref={createRef}>Create row</Button>}
      <Table aria-label="Rows">
        <Tbody>
          {rows.map((row) => (
            <Tr key={row.id} id={`rows-row-${row.id}`}>
              <Td>{row.name}</Td>
              <Td isActionCell>
                <ActionsColumn
                  items={[
                    { title: "Delete", onClick: () => requestDelete(row) },
                  ]}
                  {...rowActionsFocusProps}
                />
              </Td>
            </Tr>
          ))}
        </Tbody>
      </Table>
      {deleteDialog}
    </main>
  );
};

const renderPage = (page = <List />) => {
  const notifications = createMockNotifications();
  render(
    <NotificationsContext.Provider value={notifications}>
      {page}
    </NotificationsContext.Provider>
  );
  return notifications;
};

// Hidden too: an open dialog hides the page from the accessibility tree.
const kebabs = () =>
  screen.getAllByRole("button", { name: "Kebab toggle", hidden: true });

/** Chooses the row's Delete with the keyboard and returns the dialog. */
const deleteFromKebab = async (
  user: ReturnType<typeof userEvent.setup>,
  index: number
) => {
  await chooseFromMenu(user, kebabs()[index], "Delete");
  return screen.findByRole("dialog");
};

/** Confirms the open dialog's delete with the keyboard. */
const confirmDelete = async (
  user: ReturnType<typeof userEvent.setup>,
  dialog: HTMLElement
) => {
  within(dialog).getByRole("button", { name: "actions.delete" }).focus();
  await user.keyboard("{Enter}");
};

describe("useDeleteWithConfirm", () => {
  beforeEach(() => {
    outcome = "ok";
    answered = Promise.resolve();
    deleted = [];
  });

  it("names the entity, deletes it on confirm, says so and leaves focus on Create", async () => {
    const user = userEvent.setup();
    const onDeleted = jest.fn();
    const notifications = renderPage(<List onDeleted={onDeleted} />);
    const dialog = await deleteFromKebab(user, 1);
    expect(dialog).toHaveTextContent("Delete row?");
    expect(dialog).toHaveTextContent("Delete Beta?");

    await confirmDelete(user, dialog);
    expect(deleted).toEqual(["2"]);
    await waitFor(() =>
      expect(notifications.pushNotification).toHaveBeenCalledWith({
        title: "Row deleted",
        variant: "success",
      })
    );
    expect(onDeleted).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("button", { name: "Create row" })).toHaveFocus();
  });

  it("moves focus to the page's heading where there is no Create", async () => {
    const user = userEvent.setup();
    renderPage(<List canCreate={false} />);
    await confirmDelete(user, await deleteFromKebab(user, 0));
    await waitFor(() =>
      expect(screen.getByRole("heading", { name: "Rows" })).toHaveFocus()
    );
  });

  it("moves focus to the list's heading after a delete on a detail page", async () => {
    const user = userEvent.setup();
    const Pages: React.FC = () => {
      const [hasLeft, setHasLeft] = React.useState(false);
      return hasLeft ? (
        <h1>All rows</h1>
      ) : (
        <List canCreate={false} onDeleted={() => setHasLeft(true)} />
      );
    };
    renderPage(<Pages />);
    await confirmDelete(user, await deleteFromKebab(user, 0));
    expect(
      await screen.findByRole("heading", { name: "All rows" })
    ).toHaveFocus();
  });

  it("leaves focus where the user moved it before the delete answered", async () => {
    const user = userEvent.setup();
    let answer = () => {};
    answered = new Promise((resolve) => (answer = resolve));
    const notifications = renderPage();
    await confirmDelete(user, await deleteFromKebab(user, 1));
    kebabs()[0].focus();
    answer();
    await waitFor(() =>
      expect(notifications.pushNotification).toHaveBeenCalled()
    );
    expect(kebabs()[0]).toHaveFocus();
  });

  it("shows the server's message and returns focus when the delete fails", async () => {
    const user = userEvent.setup();
    outcome = conflict("Row is in use.");
    const onDeleted = jest.fn();
    const notifications = renderPage(<List onDeleted={onDeleted} />);
    const dialog = await deleteFromKebab(user, 0);

    await confirmDelete(user, dialog);
    await waitFor(() =>
      expect(notifications.pushNotification).toHaveBeenCalledWith({
        title: "Row is in use.",
        variant: "danger",
      })
    );
    expect(onDeleted).not.toHaveBeenCalled();
    expect(kebabs()[0]).toHaveFocus();
  });

  it("deletes nothing and returns focus to the row kebab on Escape", async () => {
    const user = userEvent.setup();
    renderPage();
    await deleteFromKebab(user, 1);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(kebabs()[1]).toHaveFocus();
    expect(deleted).toEqual([]);
  });
});
