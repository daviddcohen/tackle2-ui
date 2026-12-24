import { useState } from "react";
import * as React from "react";
import { useFormContext, useWatch } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { FileUpload } from "@patternfly/react-core";

import { Identity } from "@app/api/models";
import { HookFormPFGroupController } from "@app/components/HookFormPFFields";

/**
 * A key file uploaded or pasted into `key`, as the source kind takes a
 * private key: a Google Cloud service account key (JSON).
 */
export const KindKeyFileForm: React.FC<{
  identity?: Identity;
  label: string;
}> = ({ identity, label }) => {
  const { t } = useTranslation();
  const { control, setValue } = useFormContext();
  const values = useWatch({ control });

  const [isKeyFileRejected, setIsKeyFileRejected] = useState(false);
  const isKeyEncrypted = identity?.key === values.key;

  return (
    <HookFormPFGroupController
      control={control}
      name="key"
      fieldId="key"
      label={label}
      isRequired
      renderInput={({ field: { onChange, value, name } }) => (
        <FileUpload
          data-testid="key-file-upload"
          id="key"
          name={name}
          type="text"
          value={
            isKeyEncrypted
              ? t("agentic.provider.credentialFields.encrypted")
              : (value ?? "")
          }
          filename={values.keyFilename}
          filenamePlaceholder={t("dialog.message.dragAndDropFile")}
          dropzoneProps={{
            accept: { "application/json": [".json"] },
            onDropRejected: () => setIsKeyFileRejected(true),
          }}
          validated={isKeyFileRejected ? "error" : "default"}
          onFileInputChange={(_, file) => {
            setValue("keyFilename", file?.name ?? "");
            setIsKeyFileRejected(false);
          }}
          onDataChange={(_, value: string) => onChange(value)}
          onTextChange={(_, value: string) => onChange(value)}
          onClearClick={() => {
            onChange("");
            setValue("keyFilename", "");
            setIsKeyFileRejected(false);
          }}
          allowEditingUploadedText
          browseButtonText={t("agentic.provider.credentialFields.upload")}
        />
      )}
    />
  );
};
