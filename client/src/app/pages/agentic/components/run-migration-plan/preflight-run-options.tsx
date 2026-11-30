import * as React from "react";
import { Control, UseFormReturn } from "react-hook-form";
import { useTranslation } from "react-i18next";
import {
  Form,
  FormGroup,
  FormHelperText,
  HelperText,
  HelperTextItem,
  Radio,
  TextInput,
} from "@patternfly/react-core";

import { EntityId, MigrationPlan } from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import TypeaheadSelect from "@app/components/FilterToolbar/components/TypeaheadSelect";
import { HookFormPFGroupController } from "@app/components/HookFormPFFields";

import { PlanChoice, sharedTargetProfilePick } from "./start-groups";
import { TargetBranchCheck } from "./target-branch";
import { TargetProfileSelect } from "./target-profile-select";
import {
  MigrationPreflightValues,
  PreflightState,
} from "./use-preflight-state";

export const PREFLIGHT_FORM_ID = "migration-preflight-form";

interface PreflightRunOptionsProps {
  form: UseFormReturn<MigrationPreflightValues>;
  choice: PlanChoice;
  plans: MigrationPlan[];
  state: PreflightState;
  /** The failed run's plan: picking it for all is not an override. */
  rerunPlanId?: EntityId;
  /** The typed target branch, checked for the applications that run. */
  targetBranchCheck?: TargetBranchCheck;
  /** Run, with the form's values once they pass its rules. */
  onSubmit: (values: MigrationPreflightValues) => void;
}

/**
 * How the Run migration plan dialog runs the ready applications: the plan
 * choice (each target profile's plan, or one for all), an archetype-wide
 * target profile select where several rows choose, and the target branch.
 * From a migration plan only the target profile selects and the branch.
 * Without target profile plans every run needs an explicit plan, so the
 * dialog asks for one plan for all.
 */
export const PreflightRunOptions: React.FC<PreflightRunOptionsProps> = ({
  form,
  choice,
  plans,
  state,
  rerunPlanId,
  targetBranchCheck,
  onSubmit,
}) => {
  const { t } = useTranslation();
  const { control } = form;
  const onPlanSelectionChange = (
    planSelection: MigrationPreflightValues["planSelection"]
  ) => form.setValue("planSelection", planSelection, { shouldValidate: true });
  const { isFixedPlan } = state;
  const showsPlanChoice = !isFixedPlan && capabilities.targetProfilePlans;
  const planOptions = plans.map((plan) => ({
    value: plan.id,
    label: plan.name,
  }));

  return (
    <Form id={PREFLIGHT_FORM_ID} onSubmit={form.handleSubmit(onSubmit)}>
      {showsPlanChoice && (
        <FormGroup
          role="radiogroup"
          isStack
          fieldId="plan-selection"
          label={t("agentic.execution.planSelection")}
        >
          <Radio
            id="plan-selection-recommended"
            name="plan-selection"
            label={t("agentic.execution.recommendedPlan")}
            description={t("agentic.execution.recommendedPlanDescription")}
            isChecked={choice.planSelection === "recommended"}
            onChange={() => onPlanSelectionChange("recommended")}
          />
          <Radio
            id="plan-selection-single"
            name="plan-selection"
            label={t("agentic.execution.singlePlan")}
            description={t("agentic.execution.singlePlanDescription")}
            isChecked={choice.planSelection === "single"}
            onChange={() => onPlanSelectionChange("single")}
          />
        </FormGroup>
      )}
      {!isFixedPlan && choice.planSelection === "single" && (
        <HookFormPFGroupController
          control={control}
          name="planId"
          label={t("agentic.execution.planOverride")}
          fieldId="plan-override"
          isRequired
          renderInput={({
            field: { value, name, onChange },
            fieldState: { error, isDirty, isTouched },
          }) => (
            <>
              <TypeaheadSelect
                toggleId="plan-override-select"
                toggleAriaLabel={t("agentic.execution.planOverride")}
                ariaLabel={name}
                inputAriaLabel={t("agentic.execution.planOverride")}
                value={value}
                options={planOptions}
                onSelect={(selection) => onChange(selection ?? "")}
                placeholderText={t("agentic.execution.planOverridePlaceholder")}
              />
              {/* A plan picked for all applications overrides their target
                  profiles' plans: say what it does, unless the field shows
                  its error instead. */}
              {showsPlanChoice &&
                !(rerunPlanId != null && value === rerunPlanId) &&
                !(error && (isDirty || isTouched)) && (
                  <FormHelperText>
                    <HelperText>
                      <HelperTextItem variant="warning">
                        {t("agentic.execution.overrideCaution")}
                      </HelperTextItem>
                    </HelperText>
                  </FormHelperText>
                )}
            </>
          )}
        />
      )}
      {state.archetypePicks.map((group) => {
        const label = t("agentic.runSkills.archetypeTargetProfile", {
          archetype: group.archetype.name,
        });
        return (
          <FormGroup
            key={group.archetype.id}
            label={label}
            fieldId={`run-target-profile-archetype-${group.archetype.id}-toggle`}
          >
            <TargetProfileSelect
              id={`archetype-${group.archetype.id}`}
              label={label}
              candidates={group.profiles}
              selectedId={sharedTargetProfilePick(
                group,
                state.targetProfilePicks
              )}
              showsPlans={choice.planSelection === "recommended"}
              onSelect={(targetProfileId) =>
                state.pickArchetypeTargetProfile(group, targetProfileId)
              }
            />
          </FormGroup>
        );
      })}
      <TargetBranchField control={control} check={targetBranchCheck} />
    </Form>
  );
};

const TARGET_BRANCH_ID = "migration-target-branch";

/**
 * The target branch, with the form's required rule and the branch check
 * of the applications that run, as one field error. Built from its parts
 * rather than `HookFormPFTextInput`: that one shows only the form's own
 * error, and this one also shows the branch check's error, or says the
 * source branches could not be checked.
 */
const TargetBranchField: React.FC<{
  control: Control<MigrationPreflightValues>;
  check?: TargetBranchCheck;
}> = ({ control, check }) => {
  const { t } = useTranslation();
  return (
    <HookFormPFGroupController
      control={control}
      name="targetBranch"
      label={t("agentic.execution.targetBranch")}
      fieldId={TARGET_BRANCH_ID}
      isRequired
      errorsSuppressed
      renderInput={({
        field: { onChange, onBlur, value, name, ref },
        fieldState: { error, isDirty, isTouched },
      }) => {
        const message =
          (isDirty || isTouched ? error?.message : undefined) ?? check?.error;
        const helper =
          message != null
            ? { variant: "error" as const, text: message }
            : check?.isUnchecked
              ? {
                  variant: "warning" as const,
                  text: t("agentic.execution.targetBranchUnchecked"),
                }
              : {
                  variant: "default" as const,
                  text: t("agentic.execution.targetBranchDescription"),
                };
        return (
          <>
            <TextInput
              ref={ref}
              name={name}
              id={TARGET_BRANCH_ID}
              aria-describedby={`${TARGET_BRANCH_ID}-helper`}
              isRequired
              value={value}
              onChange={(_event, text) => onChange(text)}
              onBlur={onBlur}
              validated={message != null ? "error" : "default"}
            />
            <FormHelperText id={`${TARGET_BRANCH_ID}-helper`}>
              <HelperText>
                <HelperTextItem variant={helper.variant}>
                  {helper.text}
                </HelperTextItem>
              </HelperText>
            </FormHelperText>
          </>
        );
      }}
    />
  );
};
