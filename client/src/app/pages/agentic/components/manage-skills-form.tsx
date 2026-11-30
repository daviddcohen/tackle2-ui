import * as React from "react";
import { useForm, useWatch } from "react-hook-form";
import { useTranslation } from "react-i18next";
import {
  Button,
  ButtonVariant,
  Form,
  ModalBody,
  ModalFooter,
} from "@patternfly/react-core";

import { type Skill, attachedSkillIds } from "@app/agentic";
import { FilterSelectOptionProps } from "@app/components/FilterToolbar/FilterToolbar";
import { MultiSelect } from "@app/components/FilterToolbar/components/MultiSelect";
import { HookFormPFGroupController } from "@app/components/HookFormPFFields";
import { isSameSet, universalComparator } from "@app/utils/utils";

import type { ManageSkillsTarget } from "./manage-skills-modal";
import { PICKER_MENU_HEIGHT, PICKER_MENU_POPPER } from "./picker-menu";

export const MANAGE_SKILLS_FORM_ID = "manage-skills-form";
/** The picker's input, where the modal puts focus. */
export const MANAGE_SKILLS_INPUT_ID = "manage-skills-select-input";
export const MANAGE_SKILLS_SAVE_ID = "manage-skills-save";
const SELECT_ID = "manage-skills-select";

interface ManageSkillsFormValues {
  skills: string[];
}

/**
 * The picker options: every skill by name, described by how agents use it,
 * for an application the archetypes it already inherits the skill from, and
 * the skill's description.
 */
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
        // How agents use it comes first: it decides what attaching does.
        const policy = t(
          `agentic.skill.loadPolicy.${skill.loadPolicy ?? "skill"}`
        );
        const inheritedFrom = inheritedBy
          .filter(({ skillIds }) => skillIds.has(skill.id))
          .map(({ name }) => name)
          .sort(universalComparator);
        const facts =
          inheritedFrom.length > 0
            ? t("agentic.skill.manageSkills.optionInherited", {
                policy,
                inherited: t("agentic.skill.manageSkills.inheritedFrom", {
                  archetypes: inheritedFrom.join(", "),
                }),
              })
            : policy;
        return {
          value: skill.id,
          label: skill.name,
          optionProps: {
            description: skill.description
              ? t("agentic.skill.manageSkills.optionDescription", {
                  policy: facts,
                  description: skill.description,
                })
              : facts,
          },
        };
      });
  }, [skills, archetypes, t]);
};

export interface ManageSkillsFormProps {
  target: ManageSkillsTarget;
  skills: Skill[];
  /** Read when the form mounts only, so a background refetch keeps the selection. */
  initialSkillIds: string[];
  isSaving: boolean;
  onSave: (skillIds: string[]) => void;
  onClose: () => void;
}

/** The skills picker and the Save and Cancel footer of the Manage skills modal. */
export const ManageSkillsForm: React.FC<ManageSkillsFormProps> = ({
  target,
  skills,
  initialSkillIds,
  isSaving,
  onSave,
  onClose,
}) => {
  const { t } = useTranslation();
  const [initial] = React.useState(initialSkillIds);
  const { control, handleSubmit, setValue } = useForm<ManageSkillsFormValues>({
    defaultValues: { skills: initial },
  });
  const selected = useWatch({ control, name: "skills" });
  // When the skills arrive after the modal opened, focus moves from the
  // close button to the picker. The modal's `elementToFocus` alone cannot:
  // the focus trap sets its initial focus when the modal opens.
  React.useEffect(() => {
    document.getElementById(MANAGE_SKILLS_INPUT_ID)?.focus();
  }, []);
  const isChanged = !isSameSet(selected, initial);

  // An application already gets its archetypes' skills: the options say
  // which, so the same skill is not attached twice without noticing.
  const options = useSkillOptions(
    skills,
    target.scope === "application" ? target.archetypes : undefined
  );

  const helper =
    target.scope === "targetProfile"
      ? t("agentic.skill.manageSkills.helper.targetProfile", {
          archetype: target.archetype.name,
        })
      : t(`agentic.skill.manageSkills.helper.${target.scope}`);

  const onSubmit = ({ skills: skillIds }: ManageSkillsFormValues) => {
    if (!isChanged || isSaving) return;
    onSave(skillIds);
  };

  return (
    <>
      <ModalBody>
        <Form id={MANAGE_SKILLS_FORM_ID} onSubmit={handleSubmit(onSubmit)}>
          <HookFormPFGroupController
            control={control}
            name="skills"
            label={t("agentic.skill.manageSkills.field")}
            fieldId={MANAGE_SKILLS_INPUT_ID}
            helperText={helper}
            renderInput={({ field: { value } }) => (
              <MultiSelect
                toggleId={SELECT_ID}
                toggleAriaLabel={t("agentic.skill.manageSkills.placeholder")}
                ariaLabel={t("agentic.skill.manageSkills.field")}
                placeholderText={t("agentic.skill.manageSkills.placeholder")}
                options={options}
                values={value}
                isDisabled={isSaving}
                hasCheckbox
                hasBadge
                hasChips
                maxMenuHeight={PICKER_MENU_HEIGHT}
                popperProps={PICKER_MENU_POPPER}
                inputAriaLabel={t("agentic.skill.manageSkills.field")}
                inputAriaDescribedBy={`${MANAGE_SKILLS_INPUT_ID}-helper`}
                onSelect={(selection) => {
                  if (!selection || isSaving) return;
                  setValue(
                    "skills",
                    value.includes(selection)
                      ? value.filter((id) => id !== selection)
                      : [...value, selection],
                    { shouldDirty: true }
                  );
                }}
                onClear={() => {
                  if (isSaving) return;
                  setValue("skills", [], { shouldDirty: true });
                }}
              />
            )}
          />
        </Form>
      </ModalBody>
      <ModalFooter>
        <Button
          id={MANAGE_SKILLS_SAVE_ID}
          type="submit"
          form={MANAGE_SKILLS_FORM_ID}
          variant={ButtonVariant.primary}
          isDisabled={!isChanged}
          // Still focusable while saving, so focus stays in the dialog.
          isAriaDisabled={isSaving}
          isLoading={isSaving || undefined}
        >
          {t("actions.save")}
        </Button>
        <Button
          type="button"
          variant={ButtonVariant.link}
          isDisabled={isSaving}
          onClick={onClose}
        >
          {t("actions.cancel")}
        </Button>
      </ModalFooter>
    </>
  );
};
