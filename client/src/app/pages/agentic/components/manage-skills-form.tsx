import * as React from "react";
import { useForm, useWatch } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { Form, ModalBody } from "@patternfly/react-core";

import { type Skill, attachedSkillIds } from "@app/agentic";
import { FilterSelectOptionProps } from "@app/components/FilterToolbar/FilterToolbar";
import { HookFormPFGroupController } from "@app/components/HookFormPFFields";
import { FormModalFooter } from "@app/components/form-modal-footer";
import { useFocusOnMount } from "@app/hooks/useFocusOnMount";
import { isSameSet, universalComparator } from "@app/utils/utils";

import type { ManageSkillsTarget } from "./manage-skills-modal";
import { PickerMultiSelect } from "./picker-multi-select";

const FORM_ID = "manage-skills-form";
/** The picker's input, where the modal puts focus. */
export const MANAGE_SKILLS_INPUT_ID = "manage-skills-select-input";
const SELECT_ID = "manage-skills-select";

interface ManageSkillsFormValues {
  skills: string[];
}

/** Every skill by name, with what to know before picking it. */
const useSkillOptions = (
  skills: Skill[],
  archetypes: { id: number; name: string }[] | undefined
) => {
  const { t } = useTranslation();
  return React.useMemo<FilterSelectOptionProps[]>(() => {
    const inheritedBy = (archetypes ?? []).map((archetype) => ({
      name: archetype.name,
      skillIds: new Set(
        attachedSkillIds(skills, { scope: "archetype", id: archetype.id })
      ),
    }));
    return [...skills]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((skill) => {
        const policy =
          skill.loadPolicy === "rule"
            ? t("agentic.skill.loadPolicy.rule")
            : undefined;
        const inheritedFrom = inheritedBy
          .filter(({ skillIds }) => skillIds.has(skill.id))
          .map(({ name }) => name)
          .sort(universalComparator);
        const inherited =
          inheritedFrom.length > 0
            ? t("agentic.skill.manageSkills.inheritedFrom", {
                archetypes: inheritedFrom.join(", "),
              })
            : undefined;
        const facts =
          policy != null && inherited != null
            ? t("agentic.skill.manageSkills.optionInherited", {
                policy,
                inherited,
              })
            : (policy ?? inherited);
        const description = skill.description || undefined;
        return {
          value: skill.id,
          label: skill.name,
          optionProps: {
            description:
              facts != null && description != null
                ? t("agentic.skill.manageSkills.optionDescription", {
                    policy: facts,
                    description,
                  })
                : (facts ?? description),
          },
        };
      });
  }, [skills, archetypes, t]);
};

export interface ManageSkillsFormProps {
  target: ManageSkillsTarget;
  skills: Skill[];
  submitRef: React.Ref<HTMLButtonElement>;
  isSaving: boolean;
  onSave: (skillIds: string[]) => void;
  onClose: () => void;
}

export const ManageSkillsForm: React.FC<ManageSkillsFormProps> = ({
  target,
  skills,
  submitRef,
  isSaving,
  onSave,
  onClose,
}) => {
  const { t } = useTranslation();
  const initial = attachedSkillIds(skills, target);
  const { control, handleSubmit, setValue } = useForm<ManageSkillsFormValues>({
    defaultValues: { skills: initial },
  });
  const selected = useWatch({ control, name: "skills" });
  const focusPicker = useFocusOnMount(`#${MANAGE_SKILLS_INPUT_ID}`);
  const isChanged = !isSameSet(selected, initial);

  // An application already gets its archetypes' skills: the options say which.
  const options = useSkillOptions(
    skills,
    target.scope === "application" ? target.archetypes : undefined
  );

  const onSubmit = ({ skills: skillIds }: ManageSkillsFormValues) => {
    if (!isChanged || isSaving) return;
    onSave(skillIds);
  };

  return (
    <>
      <ModalBody>
        <Form id={FORM_ID} ref={focusPicker} onSubmit={handleSubmit(onSubmit)}>
          <HookFormPFGroupController
            control={control}
            name="skills"
            label={t("agentic.skill.manageSkills.field")}
            fieldId={MANAGE_SKILLS_INPUT_ID}
            renderInput={({ field: { value } }) => (
              <PickerMultiSelect
                toggleId={SELECT_ID}
                label={t("agentic.skill.manageSkills.field")}
                placeholder={t("agentic.skill.manageSkills.placeholder")}
                options={options}
                value={value}
                isDisabled={isSaving}
                onChange={(ids) =>
                  setValue("skills", ids, { shouldDirty: true })
                }
              />
            )}
          />
        </Form>
      </ModalBody>
      <FormModalFooter
        formId={FORM_ID}
        submitRef={submitRef}
        canSubmit={isChanged}
        isSaving={isSaving}
        onCancel={onClose}
      />
    </>
  );
};
