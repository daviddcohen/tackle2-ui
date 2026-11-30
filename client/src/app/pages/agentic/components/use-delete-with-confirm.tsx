import * as React from "react";
import { AxiosError } from "axios";
import { flushSync } from "react-dom";
import { useTranslation } from "react-i18next";
import { ButtonVariant } from "@patternfly/react-core";

import { EntityId } from "@app/agentic";
import { ConfirmDialog } from "@app/components/ConfirmDialog";
import { NotificationsContext } from "@app/components/NotificationsContext";
import { getAxiosErrorMessage } from "@app/utils/utils";

import { useReturnFocus } from "./menu-return-focus";

/** An entity's delete mutation hook, such as `useDeleteAgentMutation`. */
export type DeleteMutationHook = (
  onSuccess: () => void,
  onError: (error: AxiosError) => void
) => { mutate: (id: EntityId) => void };

export interface DeleteWithConfirmOptions<T> {
  /** Called on every render, so always the same hook. */
  useDeleteMutation: DeleteMutationHook;
  /** The dialog title, such as "Delete agent?". */
  title: string;
  /** The dialog body naming the entity being deleted. */
  message: (item: T) => React.ReactNode;
  /** The success toast, such as "Agent deleted". */
  deletedMessage: string;
  /**
   * After a successful delete, for a page that shows the deleted entity:
   * navigate to its list. It runs inside `flushSync`, so the page is gone
   * before the delete invalidates the queries: a page still on screen as
   * they refetch would read the deleted entity again (a 404). That holds
   * because the router applies `navigate` as a plain state update, which
   * `flushSync` commits; a navigation in a transition (React Router's
   * `v7_startTransition`) would not be flushed.
   */
  onDeleted?: () => void;
  /**
   * Where focus goes once a delete is confirmed, for a list whose row (and
   * with it the kebab that opened the dialog) the delete removes: the
   * list's Create button. When it cannot take focus (not rendered for a
   * user who may not create, hidden or disabled), the page heading takes it.
   */
  focusAfterDelete?: React.RefObject<HTMLElement>;
}

/**
 * Focuses `element` if it can take focus (the page shows it and it is not
 * disabled), and says whether it did.
 */
const focusIfShown = (element: HTMLElement | null) => {
  element?.focus();
  return element != null && element === document.activeElement;
};

/**
 * Focuses the page heading: the `h1` in the page's main area (the one a
 * `PageHeader` renders), or the first `h1` where there is no main area.
 * It gets `tabindex="-1"` to take focus; React leaves the attribute alone,
 * as no prop sets it. Says whether it took focus.
 */
const focusPageHeading = () => {
  const heading =
    document.querySelector<HTMLElement>("main h1") ??
    document.querySelector<HTMLElement>("h1");
  if (heading == null) return false;
  if (!heading.hasAttribute("tabindex")) heading.tabIndex = -1;
  return focusIfShown(heading);
};

/**
 * The delete flow of a list row or a detail page: a ConfirmDialog naming the
 * entity, the delete mutation, and its success or error toast. The
 * mutation's own invalidation refreshes the lists, and its `updateCache`
 * drops the deleted entity's detail query.
 *
 * `requestDelete` opens the dialog; call it from the Delete menu item or
 * button. Cancel returns focus there (a row kebab's toggle with
 * `rowActionsFocusProps`). A confirmed delete sends it to
 * `focusAfterDelete` when given, or to the page heading when that element
 * cannot take focus, and back to the opener if the delete fails. Without
 * `focusAfterDelete` (a detail page), focus goes back to the opener, and to
 * the list's heading once the page has left for its list.
 */
export const useDeleteWithConfirm = <T extends { id: EntityId }>({
  useDeleteMutation,
  title,
  message,
  deletedMessage,
  onDeleted,
  focusAfterDelete,
}: DeleteWithConfirmOptions<T>) => {
  const { t } = useTranslation();
  const { pushNotification } = React.useContext(NotificationsContext);
  const [item, setItem] = React.useState<T | null>(null);
  const returnFocus = useReturnFocus();
  // Set by a confirmed delete: focus goes here instead of to the opener.
  const focusOnClose = React.useRef<React.RefObject<HTMLElement> | null>(null);
  // What took focus in place of the opener, until the delete has an outcome.
  const focusedInstead = React.useRef<Element | null>(null);

  const { mutate } = useDeleteMutation(
    () => {
      focusedInstead.current = null;
      returnFocus.forget();
      pushNotification({ title: deletedMessage, variant: "success" });
      if (onDeleted != null) flushSync(onDeleted);
      // A detail page left for its list, and focus fell to the page body.
      if (document.activeElement === document.body) focusPageHeading();
    },
    (error) => {
      pushNotification({
        title: getAxiosErrorMessage(error),
        variant: "danger",
      });
      // The entity, and with it the opener, is still there: focus goes back
      // to it, unless the user has moved focus meanwhile.
      const moved = focusedInstead.current;
      focusedInstead.current = null;
      if (moved != null && moved === document.activeElement) {
        returnFocus.restore();
      }
    }
  );

  // After the dialog unmounted and PatternFly put focus back on the opener.
  React.useEffect(() => {
    if (item != null) return;
    const target = focusOnClose.current;
    focusOnClose.current = null;
    if (
      target != null &&
      (focusIfShown(target.current) || focusPageHeading())
    ) {
      // The opener stays remembered, for a delete that fails.
      focusedInstead.current = document.activeElement;
    } else {
      returnFocus.restore();
    }
  }, [item, returnFocus]);

  const requestDelete = React.useCallback(
    (next: T) => {
      returnFocus.capture();
      setItem(next);
    },
    [returnFocus]
  );

  const close = () => setItem(null);
  const deleteDialog =
    item == null ? null : (
      <ConfirmDialog
        isOpen
        title={title}
        message={message(item)}
        confirmBtnVariant={ButtonVariant.danger}
        confirmBtnLabel={t("actions.delete")}
        cancelBtnLabel={t("actions.cancel")}
        onCancel={close}
        onClose={close}
        onConfirm={() => {
          focusOnClose.current = focusAfterDelete ?? null;
          mutate(item.id);
          setItem(null);
        }}
      />
    );

  return { requestDelete, deleteDialog };
};
