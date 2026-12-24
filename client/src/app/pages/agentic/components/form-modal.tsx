import * as React from "react";
import { Modal, ModalHeader } from "@patternfly/react-core";

export interface FormModalProps {
  id: string;
  isOpen: boolean;
  /**
   * Changes on every opening, because react-hook-form reads its default values
   * only on mount.
   */
  formKey: React.Key;
  title: string;
  description?: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
}

interface Content {
  title: string;
  description?: React.ReactNode;
  children: React.ReactNode;
}

/**
 * A create or edit modal. PatternFly fades a closed modal out, so the title
 * and form that it showed stay until it is gone.
 */
export const FormModal: React.FC<FormModalProps> = ({
  id,
  isOpen,
  formKey,
  title,
  description,
  onClose,
  children,
}) => {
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
      variant="medium"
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
