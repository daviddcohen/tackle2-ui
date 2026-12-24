import * as React from "react";
import { AxiosError } from "axios";
import { flushSync } from "react-dom";
import { useTranslation } from "react-i18next";
import { ButtonVariant } from "@patternfly/react-core";

import { EntityId } from "@app/agentic";
import { ConfirmDialog } from "@app/components/ConfirmDialog";
import { NotificationsContext } from "@app/components/NotificationsContext";
import { getAxiosErrorMessage } from "@app/utils/utils";

export type DeleteMutationHook = (
  onSuccess: () => void,
  onError: (error: AxiosError) => void
) => { mutate: (id: EntityId) => void; isPending: boolean };

export interface DeleteWithConfirmOptions<T> {
  /** This is called on every render, so it must always be the same hook. */
  useDeleteMutation: DeleteMutationHook;
  title: string;
  message: (item: T) => React.ReactNode;
  deletedMessage: string;
  /**
   * Leaves the page of a deleted entity. It runs inside `flushSync`, because a
   * page that is still on screen would read the deleted entity again.
   */
  onDeleted?: () => void;
  /**
   * Takes focus after a delete, because the row that opened the dialog is
   * gone. The page heading takes it when this element cannot.
   */
  focusAfterDelete?: React.RefObject<HTMLElement>;
}

/** React leaves `tabindex` alone here, because no prop sets it. */
const focusPageHeading = () => {
  const heading =
    document.querySelector<HTMLElement>("main h1") ??
    document.querySelector<HTMLElement>("h1");
  if (heading == null) return;
  if (!heading.hasAttribute("tabindex")) heading.tabIndex = -1;
  heading.focus();
};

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
  const opener = React.useRef<Element | null>(null);

  const { mutate, isPending } = useDeleteMutation(
    () => {
      pushNotification({ title: deletedMessage, variant: "success" });
      if (onDeleted != null) flushSync(onDeleted);
      // The opener leaves with its row or page, so focus moves on, unless the
      // user has moved it already.
      const focused = document.activeElement;
      if (focused !== document.body && focused !== opener.current) return;
      focusAfterDelete?.current?.focus();
      if (document.activeElement !== focusAfterDelete?.current) {
        focusPageHeading();
      }
    },
    (error) =>
      pushNotification({
        title: getAxiosErrorMessage(error),
        variant: "danger",
      })
  );

  const requestDelete = (next: T) => {
    opener.current = document.activeElement;
    setItem(next);
  };
  const close = () => setItem(null);
  const deleteDialog =
    item == null ? null : (
      <ConfirmDialog
        isOpen
        title={title}
        titleIconVariant="warning"
        message={message(item)}
        confirmBtnVariant={ButtonVariant.danger}
        confirmBtnLabel={t("actions.delete")}
        cancelBtnLabel={t("actions.cancel")}
        onCancel={close}
        onClose={close}
        onConfirm={() => {
          mutate(item.id);
          setItem(null);
        }}
      />
    );

  return {
    requestDelete,
    deleteDialog,
    /** While this is true, a 404 of the entity may come from this delete. */
    isDeleting: isPending,
  };
};
