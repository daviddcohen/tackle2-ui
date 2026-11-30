import * as React from "react";
import { Modal, ModalHeader, ModalProps } from "@patternfly/react-core";

import { useModalReturnFocus } from "./menu-return-focus";

export interface FormModalProps {
  /** The modal's id; the title and description ids derive from it. */
  id: string;
  isOpen: boolean;
  /**
   * Changes on every opening (`useFormModalState`), so each opening mounts a
   * fresh form: react-hook-form reads its default values only on mount.
   */
  formKey: React.Key;
  title: string;
  description?: React.ReactNode;
  variant?: ModalProps["variant"];
  onClose: () => void;
  /** The form, as its `ModalBody` and `ModalFooter`. */
  children: React.ReactNode;
}

interface Content {
  title: string;
  description?: React.ReactNode;
  children: React.ReactNode;
}

/**
 * The shell of a create or edit modal: a PatternFly Modal labelled by its
 * title and described by its description, with the form keyed by `formKey`.
 *
 * PatternFly keeps a closed Modal on screen while it fades out, and the
 * caller's state already says closed, so the modal keeps the title and form
 * it showed while open. Focus goes back to the element that opened it (a
 * button, or the kebab toggle of the row it edits; see `useReturnFocus`).
 */
export const FormModal: React.FC<FormModalProps> = ({
  id,
  isOpen,
  formKey,
  title,
  description,
  variant = "medium",
  onClose,
  children,
}) => {
  useModalReturnFocus(isOpen);

  // What the modal showed while open, for while it closes.
  const [shown, setShown] = React.useState<Content>({
    title,
    description,
    children,
  });
  if (
    isOpen &&
    (shown.title !== title ||
      shown.description !== description ||
      shown.children !== children)
  ) {
    setShown({ title, description, children });
  }
  const content = isOpen ? { title, description, children } : shown;

  const titleId = `${id}-title`;
  const descriptionId =
    content.description != null ? `${id}-description` : undefined;
  return (
    <Modal
      id={id}
      variant={variant}
      isOpen={isOpen}
      onClose={onClose}
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
    >
      <ModalHeader
        labelId={titleId}
        title={content.title}
        description={content.description}
        descriptorId={descriptionId}
      />
      <React.Fragment key={formKey}>{content.children}</React.Fragment>
    </Modal>
  );
};
