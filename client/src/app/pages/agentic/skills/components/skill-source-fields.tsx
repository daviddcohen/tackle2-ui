import * as React from "react";
import { Control, useWatch } from "react-hook-form";
import { useTranslation } from "react-i18next";
import {
  Alert,
  DropzoneErrorCode,
  FileUpload,
  FormSection,
  TextArea,
  ToggleGroup,
  ToggleGroupItem,
} from "@patternfly/react-core";
import spacing from "@patternfly/react-styles/css/utilities/Spacing/spacing";
import textStyles from "@patternfly/react-styles/css/utilities/Text/text";

import { SkillSourceType } from "@app/agentic";
import {
  HookFormPFGroupController,
  HookFormPFTextInput,
} from "@app/components/HookFormPFFields";
import { MAX_SKILL_FILE_BYTES, SKILL_FILE_TYPES } from "@app/utils/skills";
import { getValidatedFromErrors } from "@app/utils/utils";

import type { SkillFormValues } from "./skill-form";

const SOURCE_TYPES: SkillSourceType[] = ["inline", "git", "oci"];
const SOURCE_TYPE_ID = "skill-source-type";

export const SkillSourceFields: React.FC<{
  control: Control<SkillFormValues>;
  /** The file of Import skill file, loaded before the form opened. */
  initialFilename?: string;
  onFileLoaded: (filename: string, content: string) => void;
}> = ({ control, initialFilename, onFileLoaded }) => {
  const { t } = useTranslation();
  const sourceType = useWatch({ control, name: "sourceType" });
  const [filename, setFilename] = React.useState(initialFilename ?? "");
  // The upload reads the file before the next render has its name.
  const loadingFilename = React.useRef("");
  const [isReading, setIsReading] = React.useState(false);
  const [refused, setRefused] = React.useState<{
    name: string;
    reason?: string;
  }>();
  const refusalReasons: Record<string, string> = {
    [DropzoneErrorCode.FileTooLarge]: t("dialog.message.maxfileSize"),
    [DropzoneErrorCode.FileInvalidType]: t(
      "agentic.skill.validation.contentUploadType"
    ),
    [DropzoneErrorCode.TooManyFiles]: t(
      "agentic.skill.validation.contentUploadOne"
    ),
  };

  return (
    <FormSection title={t("terms.source")} titleElement="h2">
      <HookFormPFGroupController
        control={control}
        name="sourceType"
        label={t("agentic.skill.sourceType")}
        fieldId={SOURCE_TYPE_ID}
        formGroupProps={{ role: "group" }}
        renderInput={({ field: { value, onChange } }) => (
          <ToggleGroup>
            {SOURCE_TYPES.map((type) => (
              <ToggleGroupItem
                key={type}
                text={t(`agentic.skill.sourceTypes.${type}`)}
                buttonId={`source-${type}`}
                isSelected={value === type}
                onChange={() => onChange(type)}
              />
            ))}
          </ToggleGroup>
        )}
      />

      {sourceType === "inline" && (
        // Our own text area in place of the upload's preview keeps the field's
        // helper text, focus and monospace font.
        <HookFormPFGroupController
          control={control}
          name="content"
          label={t("agentic.skill.content")}
          fieldId="skill-content"
          helperText={t("agentic.skill.contentHelp")}
          isRequired
          renderInput={({
            field: { onChange, onBlur, value, name, ref },
            fieldState: { isDirty, error, isTouched },
          }) => (
            <>
              {refused && (
                <Alert
                  isInline
                  isLiveRegion
                  variant="danger"
                  component="h2"
                  title={t("agentic.skill.importFailed", {
                    name: refused.name,
                  })}
                  className={spacing.mbMd}
                >
                  {refused.reason}
                </Alert>
              )}
              <FileUpload
                id="skill-content-file"
                type="text"
                value={value}
                filename={filename}
                filenamePlaceholder={t("dialog.message.dragAndDropFile")}
                filenameAriaLabel={t("terms.filename")}
                browseButtonText={t("agentic.skill.contentUpload")}
                browseButtonAriaDescribedby="skill-content-helper"
                clearButtonText={t("agentic.skill.contentClear")}
                dropzoneProps={{
                  accept: SKILL_FILE_TYPES,
                  maxSize: MAX_SKILL_FILE_BYTES,
                  // Not `onFileInputChange`: it also gets a refused file.
                  onDropAccepted: ([file]) => {
                    loadingFilename.current = file.name;
                    setFilename(file.name);
                    setRefused(undefined);
                  },
                  onDropRejected: ([{ file, errors }]) =>
                    setRefused({
                      name: file.name,
                      reason: refusalReasons[errors[0].code],
                    }),
                }}
                onDataChange={(_event, text) => {
                  onChange(text);
                  onFileLoaded(loadingFilename.current, text);
                }}
                onReadStarted={() => setIsReading(true)}
                onReadFinished={() => setIsReading(false)}
                onClearClick={() => {
                  setFilename("");
                  setRefused(undefined);
                  onChange("");
                  // Clear is now disabled, and the focus would be lost.
                  document.getElementById("skill-content")?.focus();
                }}
                isLoading={isReading}
                hideDefaultPreview
              >
                <TextArea
                  ref={ref}
                  name={name}
                  id="skill-content"
                  aria-describedby="skill-content-helper"
                  isRequired
                  onChange={onChange}
                  onBlur={onBlur}
                  value={value}
                  validated={getValidatedFromErrors(error, isDirty, isTouched)}
                  rows={8}
                  resizeOrientation="vertical"
                  className={textStyles.fontFamilyMonospace}
                />
              </FileUpload>
            </>
          )}
        />
      )}

      {sourceType === "git" && (
        <>
          <HookFormPFTextInput
            control={control}
            name="repoUrl"
            label={t("agentic.skill.repositoryUrl")}
            fieldId="skill-repo-url"
            helperText={t("agentic.skill.repositoryHelp")}
            isRequired
          />
          <HookFormPFTextInput
            control={control}
            name="repoBranch"
            label={t("agentic.skill.branch")}
            fieldId="skill-repo-branch"
            helperText={t("agentic.skill.branchHelp")}
          />
          <HookFormPFTextInput
            control={control}
            name="repoPath"
            label={t("agentic.skill.path")}
            fieldId="skill-repo-path"
            helperText={t("agentic.skill.pathHelp")}
          />
        </>
      )}

      {sourceType === "oci" && (
        <>
          <HookFormPFTextInput
            control={control}
            name="imageRef"
            label={t("agentic.skill.imageReference")}
            fieldId="skill-image-ref"
            helperText={t("agentic.skill.imageHelp")}
            isRequired
          />
          {/* The same value as the Git Path: both are spec.subPath. */}
          <HookFormPFTextInput
            control={control}
            name="repoPath"
            label={t("agentic.skill.path")}
            fieldId="skill-image-path"
            helperText={t("agentic.skill.imagePathHelp")}
          />
        </>
      )}
    </FormSection>
  );
};
