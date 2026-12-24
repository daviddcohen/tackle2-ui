import * as React from "react";
import { useTranslation } from "react-i18next";
import {
  Alert,
  Bullseye,
  Button,
  ButtonVariant,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  Spinner,
} from "@patternfly/react-core";

import { useModalLayerEscape } from "@app/pages/agentic/components/modal-layer-escape";

export const OptionsModalLoading: React.FC<{
  submitLabel?: string;
  onCancel: () => void;
}> = ({ submitLabel, onCancel }) => {
  const { t } = useTranslation();
  return (
    <>
      <ModalBody>
        <Bullseye>
          <Spinner size="lg" aria-valuetext={t("terms.loading")} />
        </Bullseye>
      </ModalBody>
      <ModalFooter>
        <Button variant={ButtonVariant.primary} isDisabled>
          {submitLabel ?? t("actions.save")}
        </Button>
        <Button variant={ButtonVariant.link} onClick={onCancel}>
          {t("actions.cancel")}
        </Button>
      </ModalFooter>
    </>
  );
};

/**
 * A dialog whose form picks from a list. `children` is the form, falsy until
 * the list is there; until then the dialog shows a spinner, or why there is
 * nothing to pick.
 */
export const OptionsModal: React.FC<{
  id: string;
  title: string;
  variant?: "small" | "medium";
  elementToFocus: string;
  isSaving: boolean;
  isLoading?: boolean;
  isError: boolean;
  errorTitle: string;
  emptyTitle: string;
  emptyAction?: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
}> = ({
  id,
  title,
  variant = "small",
  elementToFocus,
  isSaving,
  isLoading,
  isError,
  errorTitle,
  emptyTitle,
  emptyAction,
  onClose,
  children,
}) => {
  const { t } = useTranslation();
  const titleId = `${id}-title`;
  const layerEscape = useModalLayerEscape({ onClose, isBusy: isSaving });
  const notice = (
    <>
      <ModalBody>
        <Alert
          component="h2"
          variant={isError ? "danger" : "info"}
          isInline
          isPlain={isError}
          title={isError ? errorTitle : emptyTitle}
          actionLinks={isError ? undefined : emptyAction}
        >
          {isError && t("message.tryAgainLater")}
        </Alert>
      </ModalBody>
      <ModalFooter>
        <Button variant={ButtonVariant.primary} onClick={onClose}>
          {t("actions.close")}
        </Button>
      </ModalFooter>
    </>
  );
  return (
    <Modal
      {...layerEscape}
      variant={variant}
      isOpen
      onClose={() => {
        if (!isSaving) onClose();
      }}
      aria-labelledby={titleId}
      id={id}
      elementToFocus={children ? elementToFocus : undefined}
    >
      <ModalHeader labelId={titleId} title={title} />
      {children ||
        (isLoading ? <OptionsModalLoading onCancel={onClose} /> : notice)}
    </Modal>
  );
};
