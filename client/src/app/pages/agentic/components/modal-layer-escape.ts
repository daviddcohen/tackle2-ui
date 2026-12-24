import * as React from "react";
import menuStyles from "@patternfly/react-styles/css/components/Menu/menu";
import menuToggleStyles from "@patternfly/react-styles/css/components/MenuToggle/menu-toggle";
import modalStyles from "@patternfly/react-styles/css/components/ModalBox/modal-box";
import popoverStyles from "@patternfly/react-styles/css/components/Popover/popover";

import { inOpenModal } from "./picker-menu";

const MENU = `.${menuStyles.menu}`;
const POPOVER = `.${popoverStyles.popover}`;

/** Of a split toggle, the button that opens the menu. */
const MENU_TOGGLE = `.${menuToggleStyles.menuToggleButton}, .${menuToggleStyles.menuToggle}`;

/**
 * Lets Escape close an open menu or popover and leave the modal open.
 * PatternFly's Modal otherwise closes as well, or stays open with its focus
 * trap switched off. Menus must open inside the modal, because a click outside
 * it also ends the trap. While `isBusy`, Escape does nothing.
 */
export const useModalLayerEscape = ({
  onClose,
  isBusy = false,
  modalId,
}: {
  onClose: () => void;
  isBusy?: boolean;
  modalId?: string;
}) => {
  const isLayerOpen = React.useRef(false);
  const lastToggle = React.useRef<HTMLElement | null>(null);
  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        const own =
          modalId != null ? document.getElementById(modalId) : inOpenModal();
        // PatternFly adds what opens to the end of the document. A menu or
        // popover before the modal belongs to the page behind: the menu that
        // opened the modal is still there for a moment.
        const isInsideOrAfter = (layer: Element) =>
          own != null &&
          (own.compareDocumentPosition(layer) &
            Node.DOCUMENT_POSITION_FOLLOWING) !==
            0;
        // A modal that was opened over this one takes the Escape.
        const isModalAbove = [
          ...document.querySelectorAll(`.${modalStyles.modalBox}`),
        ].some((box) => !own?.contains(box) && isInsideOrAfter(box));
        isLayerOpen.current =
          isModalAbove ||
          [...document.querySelectorAll(`${MENU}, ${POPOVER}`)].some(
            isInsideOrAfter
          );
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [modalId]);
  return {
    onClickCapture: (event: React.MouseEvent<HTMLDivElement>) => {
      const toggle = (event.target as HTMLElement).closest<HTMLElement>(
        MENU_TOGGLE
      );
      if (toggle != null) lastToggle.current = toggle;
    },
    onKeyDown: (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (event.key !== "Escape") return;
      if (isBusy) {
        event.stopPropagation();
        return;
      }
      if (!isLayerOpen.current) return;
      event.stopPropagation();
      const own = modalId != null ? document.getElementById(modalId) : null;
      if ((own ?? event.currentTarget).querySelector(MENU) == null) return;
      const toggle =
        (event.target as HTMLElement).closest<HTMLElement>(MENU_TOGGLE) ??
        lastToggle.current;
      // PatternFly closes a menu on a click outside it.
      event.currentTarget.click();
      toggle?.focus();
    },
    onEscapePress: () => {
      if (!isBusy && !isLayerOpen.current) onClose();
    },
  };
};
