import * as React from "react";
import { AxiosError } from "axios";
import { useTranslation } from "react-i18next";
import { ButtonVariant } from "@patternfly/react-core";

import { ModelProjection } from "@app/agentic";
import { ConfirmDialog } from "@app/components/ConfirmDialog";
import { NotificationsContext } from "@app/components/NotificationsContext";
import { useSetDefaultModelMutation } from "@app/queries/agentic";
import { getAxiosErrorMessage } from "@app/utils/utils";

/** Set as default: the dialog, which names the default it replaces. */
export const useSetDefaultModel = (currentDefault?: ModelProjection) => {
  const { t } = useTranslation();
  const { pushNotification } = React.useContext(NotificationsContext);
  const [model, setModel] = React.useState<ModelProjection | null>(null);

  const { mutate: setDefault } = useSetDefaultModelMutation(
    () =>
      pushNotification({
        title: t("agentic.model.defaultUpdated"),
        variant: "success",
      }),
    (error: AxiosError) =>
      pushNotification({
        title: getAxiosErrorMessage(error),
        variant: "danger",
      })
  );

  const close = () => setModel(null);
  const setDefaultDialog =
    model == null ? null : (
      <ConfirmDialog
        title={t("agentic.model.setDefaultTitle")}
        message={
          currentDefault
            ? t("agentic.model.setDefaultBody", {
                model: model.name,
                current: currentDefault.name,
              })
            : t("agentic.model.setDefaultBodyFirst", { model: model.name })
        }
        isOpen
        confirmBtnVariant={ButtonVariant.primary}
        confirmBtnLabel={t("agentic.model.setDefault")}
        cancelBtnLabel={t("actions.cancel")}
        onCancel={close}
        onClose={close}
        onConfirm={() => {
          setDefault(model.id);
          close();
        }}
      />
    );

  return { requestSetDefault: setModel, setDefaultDialog };
};
