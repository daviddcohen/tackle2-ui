import * as React from "react";
import { Control } from "react-hook-form";
import { useTranslation } from "react-i18next";
import * as yup from "yup";
import { FormGroupLabelHelp, Popover } from "@patternfly/react-core";
import { c_dual_list_selector_GridTemplateColumns_pane_MinMax_min as paneMinWidth } from "@patternfly/react-tokens";

import type { Archetype, Ref, TargetProfile } from "@app/api/models";
import { FilterSelectOptionProps } from "@app/components/FilterToolbar/FilterToolbar";
import TypeaheadSelect from "@app/components/FilterToolbar/components/TypeaheadSelect";
import {
  HookFormPFGroupController,
  HookFormPFTextInput,
} from "@app/components/HookFormPFFields";
import { DualListSelector } from "@app/components/dual-list-selector";
import { duplicateNameCheck } from "@app/utils/utils";

/**
 * The values of every target profile form; a form that shows one field saves
 * only that field. Generators and the analysis profile are refs, because the
 * lists may no longer have them.
 */
export interface TargetProfileFormValues {
  name: string;
  generators: Ref[];
  analysisProfile: Ref | null;
}

/** The first control of each field, where a dialog puts focus. */
export const NAME_FIELD_ID = "target-profile-name";
export const GENERATORS_FIELD_ID = "target-profile-generators";
const ANALYSIS_PROFILE_TOGGLE_ID = "analysis-profile-select-toggle";
export const ANALYSIS_PROFILE_FIELD_ID = `${ANALYSIS_PROFILE_TOGGLE_ID}-input`;

/**
 * The name is unique within the archetype. `profile` is the one being renamed.
 */
export const useTargetProfileSchema = (
  archetype: Archetype,
  profile: TargetProfile | null
) => {
  const { t } = useTranslation();
  return yup.object().shape({
    name: yup
      .string()
      .trim()
      .required(t("validation.required"))
      .min(3, t("validation.minLength", { length: 3 }))
      .max(120, t("validation.maxLength", { length: 120 }))
      .test(
        "unique-name",
        t("validation.duplicateTargetProfileName"),
        (value) =>
          duplicateNameCheck(archetype.profiles ?? [], profile, value ?? "")
      ),
    generators: yup
      .array()
      .of(yup.object({ id: yup.number(), name: yup.string() })),
    analysisProfile: yup
      .object()
      .shape({ id: yup.number(), name: yup.string() })
      .nullable(),
  });
};

interface FieldProps {
  control: Control<TargetProfileFormValues>;
}

export const TargetProfileNameField: React.FC<FieldProps> = ({ control }) => {
  const { t } = useTranslation();
  return (
    <HookFormPFTextInput
      control={control}
      name="name"
      label={t("terms.name")}
      fieldId={NAME_FIELD_ID}
      isRequired
    />
  );
};

export const TargetProfileGeneratorsField: React.FC<
  FieldProps & { generators: Ref[] }
> = ({ control, generators }) => {
  const { t } = useTranslation();
  return (
    <HookFormPFGroupController
      control={control}
      name="generators"
      label={t("terms.generators")}
      labelIcon={
        <Popover bodyContent={t("message.generatorsHelp")}>
          <FormGroupLabelHelp aria-label={t("message.generatorsHelpLabel")} />
        </Popover>
      }
      fieldId={GENERATORS_FIELD_ID}
      formGroupProps={{ role: "group" }}
      renderInput={({ field: { value: chosenGenerators, onChange } }) => (
        <div id={GENERATORS_FIELD_ID}>
          <DualListSelector
            // By default each list needs 12.5rem, which cuts off the second one
            // on a phone.
            style={{ [paneMinWidth.name]: 0 } as React.CSSProperties}
            allOptions={generators.map(({ name }) => name)}
            chosenOptions={chosenGenerators.map(({ name }) => name)}
            onChange={(chosenNames) =>
              onChange(
                generators.filter(({ name }) => chosenNames.includes(name))
              )
            }
            allOptionsTitle={t("terms.available")}
            chosenOptionsTitle={t("terms.chosen")}
          />
        </div>
      )}
    />
  );
};

export const TargetProfileAnalysisProfileField: React.FC<
  FieldProps & {
    options: FilterSelectOptionProps[];
    findProfileById: (id: number | undefined) => Ref | undefined;
  }
> = ({ control, options, findProfileById }) => {
  const { t } = useTranslation();
  return (
    <HookFormPFGroupController
      control={control}
      name="analysisProfile"
      label={t("terms.analysisProfile")}
      fieldId={ANALYSIS_PROFILE_FIELD_ID}
      renderInput={({ field: { value, onChange } }) => (
        <TypeaheadSelect
          toggleId={ANALYSIS_PROFILE_TOGGLE_ID}
          placeholderText={t("wizard.label.selectAnalysisProfile")}
          toggleAriaLabel={t("terms.analysisProfile")}
          ariaLabel={t("terms.analysisProfile")}
          inputAriaLabel={t("terms.analysisProfile")}
          value={value != null ? String(value.id) : undefined}
          options={options}
          onSelect={(selectedId) =>
            onChange(
              selectedId != null
                ? (findProfileById(Number(selectedId)) ?? null)
                : null
            )
          }
        />
      )}
    />
  );
};
