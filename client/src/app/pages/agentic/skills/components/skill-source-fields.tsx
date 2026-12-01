import * as React from "react";
import { Control, useWatch } from "react-hook-form";
import { useTranslation } from "react-i18next";
import {
  FormSection,
  TextArea,
  ToggleGroup,
  ToggleGroupItem,
} from "@patternfly/react-core";
import textStyles from "@patternfly/react-styles/css/utilities/Text/text";

import { SkillSourceType } from "@app/agentic";
import {
  HookFormPFGroupController,
  HookFormPFTextInput,
} from "@app/components/HookFormPFFields";
import { getValidatedFromErrors } from "@app/utils/utils";

import type { SkillFormValues } from "./skill-form";

const SOURCE_TYPES: SkillSourceType[] = ["inline", "git", "oci"];
const SOURCE_TYPE_ID = "skill-source-type";

/**
 * The Source section of the skill form: the source type, then the fields of
 * that type (inline content, a Git repository or an OCI image, each of the
 * last two with the skill's directory in it).
 */
export const SkillSourceFields: React.FC<{
  control: Control<SkillFormValues>;
}> = ({ control }) => {
  const { t } = useTranslation();
  const sourceType = useWatch({ control, name: "sourceType" });

  return (
    <FormSection title={t("terms.source")}>
      <HookFormPFGroupController
        control={control}
        name="sourceType"
        label={t("agentic.skill.sourceType")}
        fieldId={SOURCE_TYPE_ID}
        helperText={t("agentic.skill.sourceTypeHelp")}
        // The label names the group of toggle buttons; no single control
        // has the field's id.
        formGroupProps={{
          role: "group",
          "aria-describedby": `${SOURCE_TYPE_ID}-helper`,
        }}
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
        // Not HookFormPFTextArea: it puts `className` on the form group, and
        // only the content is monospace, not its label and helper.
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
