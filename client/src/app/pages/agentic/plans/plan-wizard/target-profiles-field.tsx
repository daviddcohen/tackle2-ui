import * as React from "react";
import { TFunction } from "i18next";
import { Control } from "react-hook-form";
import { useTranslation } from "react-i18next";
import {
  FormHelperText,
  HelperText,
  HelperTextItem,
} from "@patternfly/react-core";

import {
  MigrationPath,
  MigrationPlan,
  compareMigrationPaths,
} from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { useHasSomeScopes } from "@app/auth";
import { HookFormPFGroupController } from "@app/components/HookFormPFFields";
import { PickerMultiSelect } from "@app/pages/agentic/components/picker-multi-select";
import { useFetchMigrationPlans } from "@app/queries/agentic";
import { useFetchArchetypes } from "@app/queries/archetypes";
import { agenticWorkflowsReadScopes, archetypesWriteScopes } from "@app/scopes";

import { targetProfileName } from "../components/target-profiles";

import { PlanFormValues } from "./plan-form";

const TOGGLE_ID = "plan-target-profiles";

export interface TargetProfileChoice {
  id: string;
  archetypeId: number;
  archetypeName: string;
  profileName: string;
  /** The plan that the profile uses today, unless it is this one. */
  otherPlan?: MigrationPlan;
}

export const toMigrationPath = (
  choice: TargetProfileChoice
): MigrationPath => ({
  archetype: { id: choice.archetypeId, name: choice.archetypeName },
  targetProfile: { id: Number(choice.id), name: choice.profileName },
});

export const targetProfileLabel = (t: TFunction, choice: TargetProfileChoice) =>
  targetProfileName(
    t,
    { name: choice.profileName },
    { name: choice.archetypeName }
  );

/**
 * The plan is part of the target profile, so assigning it writes the archetype.
 */
export const useCanAssignTargetProfiles = () => {
  const canWriteArchetypes = useHasSomeScopes(archetypesWriteScopes);
  const canReadPlans = useHasSomeScopes(agenticWorkflowsReadScopes);
  return capabilities.targetProfilePlans && canWriteArchetypes && canReadPlans;
};

/**
 * The choices always hold the profiles of `plan`, also when the archetypes
 * could not be read, so that an edit never reads as not assigned.
 */
export const useTargetProfileChoices = (
  plan: MigrationPlan | null,
  enabled: boolean
) => {
  const planId = plan?.id;
  const archetypesQuery = useFetchArchetypes(false, enabled);
  const plansQuery = useFetchMigrationPlans({ enabled });
  const choices = React.useMemo(() => {
    const planOf = new Map<number, MigrationPlan>();
    plansQuery.migrationPlans.forEach((other) =>
      (other.migrationPaths ?? []).forEach(({ targetProfile }) =>
        planOf.set(Number(targetProfile.id), other)
      )
    );
    const listed = archetypesQuery.archetypes.flatMap((archetype) =>
      (archetype.profiles ?? []).map((profile): TargetProfileChoice => {
        const used = planOf.get(profile.id);
        return {
          id: String(profile.id),
          archetypeId: archetype.id,
          archetypeName: archetype.name,
          profileName: profile.name,
          otherPlan: used != null && used.id !== planId ? used : undefined,
        };
      })
    );
    const saved = (plan?.migrationPaths ?? []).flatMap(
      ({ archetype, targetProfile }): TargetProfileChoice[] =>
        listed.some((choice) => choice.id === String(targetProfile.id))
          ? []
          : [
              {
                id: String(targetProfile.id),
                archetypeId: Number(archetype.id),
                archetypeName: archetype.name,
                profileName: targetProfile.name,
              },
            ]
    );
    return [...listed, ...saved].sort((a, b) =>
      compareMigrationPaths(toMigrationPath(a), toMigrationPath(b))
    );
  }, [archetypesQuery.archetypes, plansQuery.migrationPlans, plan, planId]);
  return {
    choices,
    isLoading: archetypesQuery.isFetching || plansQuery.isLoading,
    // When the target profiles of a plan are unknown, the plan that a profile
    // uses now is unknown too, and it must not read as none.
    isError:
      (plan != null && plan.migrationPaths == null) ||
      plansQuery.migrationPlans.some((read) => read.migrationPaths == null) ||
      (archetypesQuery.error != null && !archetypesQuery.isRefetchError) ||
      (plansQuery.fetchError != null && !plansQuery.isRefetchError),
  };
};

export interface TargetProfilesFieldProps {
  control: Control<PlanFormValues>;
  choices: TargetProfileChoice[];
  isLoading: boolean;
  isError: boolean;
}

export const TargetProfilesField: React.FC<TargetProfilesFieldProps> = ({
  control,
  choices,
  isLoading,
  isError,
}) => {
  const { t } = useTranslation();
  const label = t("agentic.plan.targetProfilesField.label");
  const placeholder = isLoading
    ? t("agentic.plan.targetProfilesField.loading")
    : t("agentic.plan.targetProfilesField.placeholder");
  const options = choices.map((choice) => ({
    value: choice.id,
    label: targetProfileLabel(t, choice),
    optionProps:
      choice.otherPlan != null
        ? {
            description: t("agentic.plan.targetProfilesField.usesPlan", {
              plan: choice.otherPlan.name,
            }),
          }
        : undefined,
  }));
  return (
    <HookFormPFGroupController
      control={control}
      name="targetProfileIds"
      label={label}
      fieldId={`${TOGGLE_ID}-input`}
      renderInput={({ field: { value, onChange } }) => (
        <>
          <PickerMultiSelect
            toggleId={TOGGLE_ID}
            label={label}
            placeholder={placeholder}
            inputAriaDescribedBy={isError ? `${TOGGLE_ID}-helper` : undefined}
            options={options}
            value={choices.flatMap((choice) =>
              value.includes(choice.id) ? [choice.id] : []
            )}
            onChange={onChange}
            isDisabled={isLoading || isError}
            toggleStatus={isError ? "danger" : undefined}
            hasBadge={false}
          />
          {isError && (
            <FormHelperText id={`${TOGGLE_ID}-helper`}>
              <HelperText>
                <HelperTextItem variant="error">
                  {t("agentic.plan.targetProfilesField.loadFailed")}
                </HelperTextItem>
              </HelperText>
            </FormHelperText>
          )}
        </>
      )}
    />
  );
};
