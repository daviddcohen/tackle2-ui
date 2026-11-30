import * as React from "react";
import userEvent from "@testing-library/user-event";
import { AxiosError, AxiosResponse } from "axios";
import { Button } from "@patternfly/react-core";
import { ActionsColumn, Table, Tbody, Td, Tr } from "@patternfly/react-table";

import { EntityId } from "@app/agentic";
import { NotificationsContext } from "@app/components/NotificationsContext";
import { chooseFromMenu } from "@app/test-config/menu-keyboard";
import {
  act,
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

/**
 * What the next delete answers, and the ids deleted so far. With `isHeld`,
 * the delete answers only once the test calls `answer`.
 */
let outcome: "ok" | AxiosError = "ok";
let deleted: EntityId[] = [];
let isHeld = false;
let answer = () => {};
const useFakeDelete: DeleteMutationHook = (onSuccess, onError) => ({
  mutate: (id) => {
    deleted.push(id);
    const reply = () => (outcome === "ok" ? onSuccess() : onError(outcome));
    if (isHeld) {
      answer = reply;
    } else {
      void Promise.resolve().then(reply);
    }
  },
});

const conflict = (message: string) =>
  new AxiosError("Request failed", "ERR_BAD_REQUEST", undefined, undefined, {
    status: 409,
    data: { message },
  } as AxiosResponse);

/**
 * A page with a heading and a list whose row kebabs delete the row, with a
 * Create button: not rendered, as for a user who may not create, with
 * `create: "none"`, and disabled with `create: "disabled"`.
 */
const List: React.FC<{
  onDeleted?: () => void;
  withFocusAfterDelete?: boolean;
  create?: "shown" | "disabled" | "none";
}> = ({ onDeleted, withFocusAfterDelete = true, create = "shown" }) => {
  const createRef = React.useRef<HTMLButtonElement>(null);
  const { requestDelete, deleteDialog } = useDeleteWithConfirm<Row>({
    useDeleteMutation: useFakeDelete,
    title: "Delete row?",
    message: (row) => `Delete ${row.name}?`,
    deletedMessage: "Row deleted",
    onDeleted,
    focusAfterDelete: withFocusAfterDelete ? createRef : undefined,
  });
  return (
    <main>
      <h1>Rows</h1>
      {create !== "none" && (
        <Button ref={createRef} isDisabled={create === "disabled"}>
          Create row
        </Button>
      )}
      <Table aria-label="Rows">
        <Tbody>
          {rows.map((row) => (
            <Tr key={row.id} id={`rows-row-${row.id}`}>
              <Td>{row.name}</Td>
              <Td isActionCell>
                <ActionsColumn
                  items={[
                    { title: "Edit", onClick: jest.fn() },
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

const renderList = (props: React.ComponentProps<typeof List> = {}) => {
  const notifications = createMockNotifications();
  render(
    <NotificationsContext.Provider value={notifications}>
      <header>
        <h1>Konveyor</h1>
      </header>
      <List {...props} />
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
    deleted = [];
    isHeld = false;
  });

  it("names the entity, deletes it on confirm and says so", async () => {
    const user = userEvent.setup();
    const onDeleted = jest.fn();
    const notifications = renderList({ onDeleted });
    const dialog = await deleteFromKebab(user, 1);
    expect(dialog).toHaveTextContent("Delete row?");
    expect(dialog).toHaveTextContent("Delete Beta?");

    await user.click(
      within(dialog).getByRole("button", { name: "actions.delete" })
    );
    expect(deleted).toEqual(["2"]);
    await waitFor(() =>
      expect(notifications.pushNotification).toHaveBeenCalledWith({
        title: "Row deleted",
        variant: "success",
      })
    );
    expect(onDeleted).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("shows the server's message when the delete fails", async () => {
    const user = userEvent.setup();
    outcome = conflict("Row is in use.");
    const onDeleted = jest.fn();
    const notifications = renderList({ onDeleted });
    const dialog = await deleteFromKebab(user, 0);

    await user.click(
      within(dialog).getByRole("button", { name: "actions.delete" })
    );
    await waitFor(() =>
      expect(notifications.pushNotification).toHaveBeenCalledWith({
        title: "Row is in use.",
        variant: "danger",
      })
    );
    expect(onDeleted).not.toHaveBeenCalled();
  });

  it("deletes nothing and returns focus to the row kebab on Escape", async () => {
    const user = userEvent.setup();
    renderList();
    await deleteFromKebab(user, 1);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(kebabs()[1]).toHaveFocus();
    expect(deleted).toEqual([]);
  });

  it("returns focus to the row kebab on Cancel", async () => {
    const user = userEvent.setup();
    renderList();
    const dialog = await deleteFromKebab(user, 0);
    await user.click(
      within(dialog).getByRole("button", { name: "actions.cancel" })
    );
    expect(kebabs()[0]).toHaveFocus();
  });

  it("moves focus to the given element once a delete is confirmed", async () => {
    const user = userEvent.setup();
    renderList();
    await confirmDelete(user, await deleteFromKebab(user, 0));
    expect(screen.getByRole("button", { name: "Create row" })).toHaveFocus();
  });

  it("moves focus to the page heading once a delete is confirmed in a list without Create", async () => {
    const user = userEvent.setup();
    renderList({ create: "none" });
    await confirmDelete(user, await deleteFromKebab(user, 0));
    const heading = screen.getByRole("heading", { name: "Rows" });
    expect(heading).toHaveFocus();
    expect(heading).toHaveAttribute("tabindex", "-1");
  });

  it("moves focus to the page heading when the Create button cannot take focus", async () => {
    const user = userEvent.setup();
    renderList({ create: "disabled" });
    await confirmDelete(user, await deleteFromKebab(user, 1));
    expect(screen.getByRole("heading", { name: "Rows" })).toHaveFocus();
  });

  it("returns focus to the row kebab when the delete fails", async () => {
    const user = userEvent.setup();
    outcome = conflict("Row is in use.");
    const notifications = renderList();
    await confirmDelete(user, await deleteFromKebab(user, 1));
    await waitFor(() =>
      expect(notifications.pushNotification).toHaveBeenCalledWith({
        title: "Row is in use.",
        variant: "danger",
      })
    );
    expect(kebabs()[1]).toHaveFocus();
  });

  it("leaves focus where the user moved it when the delete then fails", async () => {
    const user = userEvent.setup();
    outcome = conflict("Row is in use.");
    isHeld = true;
    renderList();
    await confirmDelete(user, await deleteFromKebab(user, 1));
    expect(screen.getByRole("button", { name: "Create row" })).toHaveFocus();
    kebabs()[0].focus();

    act(() => answer());
    expect(kebabs()[0]).toHaveFocus();
  });

  it("returns focus to the opener after a confirm without such an element", async () => {
    const user = userEvent.setup();
    const notifications = renderList({ withFocusAfterDelete: false });
    await confirmDelete(user, await deleteFromKebab(user, 0));
    await waitFor(() =>
      expect(notifications.pushNotification).toHaveBeenCalledWith({
        title: "Row deleted",
        variant: "success",
      })
    );
    expect(kebabs()[0]).toHaveFocus();
  });

  it("moves focus to the list's heading once a detail page's delete has left for the list", async () => {
    const user = userEvent.setup();
    const Page: React.FC = () => {
      const [hasLeft, setHasLeft] = React.useState(false);
      return hasLeft ? (
        <main>
          <h1>All rows</h1>
        </main>
      ) : (
        <List withFocusAfterDelete={false} onDeleted={() => setHasLeft(true)} />
      );
    };
    render(
      <NotificationsContext.Provider value={createMockNotifications()}>
        <header>
          <h1>Konveyor</h1>
        </header>
        <Page />
      </NotificationsContext.Provider>
    );
    await confirmDelete(user, await deleteFromKebab(user, 0));
    expect(
      await screen.findByRole("heading", { name: "All rows" })
    ).toHaveFocus();
  });
});
