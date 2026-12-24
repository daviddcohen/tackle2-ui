import * as React from "react";
import { useTranslation } from "react-i18next";
import { Button, ButtonVariant, ModalFooter } from "@patternfly/react-core";

export const FormModalFooter: React.FC<{
  formId: string;
  submitLabel?: string;
  submitRef?: React.Ref<HTMLButtonElement>;
  canSubmit: boolean;
  isSaving: boolean;
  onCancel: () => void;
}> = ({ formId, submitLabel, submitRef, canSubmit, isSaving, onCancel }) => {
  const { t } = useTranslation();
  return (
    <ModalFooter>
      <Button
        ref={submitRef}
        type="submit"
        form={formId}
        variant={ButtonVariant.primary}
        isDisabled={!canSubmit}
        // Stays focusable while saving, so focus does not leave the dialog.
        isAriaDisabled={isSaving}
        isLoading={isSaving || undefined}
      >
        {submitLabel ?? t("actions.save")}
      </Button>
      <Button
        type="button"
        variant={ButtonVariant.link}
        isDisabled={isSaving}
        onClick={onCancel}
      >
        {t("actions.cancel")}
      </Button>
    </ModalFooter>
  );
};
