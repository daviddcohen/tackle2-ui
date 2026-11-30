import * as React from "react";
import { AxiosError } from "axios";
import { useTranslation } from "react-i18next";
import { ButtonVariant } from "@patternfly/react-core";

import { ModelProjection } from "@app/agentic";
import { ConfirmDialog } from "@app/components/ConfirmDialog";
import { NotificationsContext } from "@app/components/NotificationsContext";
import { useModalReturnFocus } from "@app/pages/agentic/components/menu-return-focus";
import { useSetDefaultModelMutation } from "@app/queries/agentic";
import { getAxiosErrorMessage } from "@app/utils/utils";

/**
 * The Set as default flow of the Models list (`capabilities.defaultModel`):
 * a confirmation naming the default it replaces, then the mutation and its
 * toast. `requestSetDefault` opens the dialog from the row's menu item;
 * closing it returns focus to the row's kebab.
 */
export const useSetDefaultModel = (currentDefault?: ModelProjection) => {
  const { t } = useTranslation();
  const { pushNotification } = React.useContext(NotificationsContext);
  const [model, setModel] = React.useState<ModelProjection | null>(null);
  useModalReturnFocus(model != null);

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
