import * as React from "react";
import { yupResolver } from "@hookform/resolvers/yup";
import { AxiosError } from "axios";
import { FieldErrors, useFieldArray, useForm, useWatch } from "react-hook-form";
import { useTranslation } from "react-i18next";

import {
  EntityRef,
  MigrationPlan,
  ResolvePlanSkillsRequest,
} from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { NotificationsContext } from "@app/components/NotificationsContext";
import {
  planSkillsState,
  useCreateMigrationPlanMutation,
  useFetchMigrationPlans,
  useResolvePlanSkills,
  useUpdateMigrationPlanMutation,
} from "@app/queries/agentic";
import { getAxiosErrorMessage } from "@app/utils/utils";

import { useLoadedAgentsAndModels } from "../components/use-loaded-agents-and-models";

import {
  PlanFormValues,
  newStage,
  planFormSchemas,
  planNameErrorOf,
  toFormValues,
  toPlanRequest,
} from "./plan-form";
import { DraftStageTitle, draftSkills } from "./plan-skills";

const NO_PLANS: MigrationPlan[] = [];

export const DETAILS_STEP_ID = "step-plan-details";
export const STAGES_STEP_ID = "step-stages";
export type EditableStepId = typeof DETAILS_STEP_ID | typeof STAGES_STEP_ID;

/** The first wizard step that holds an invalid field, if any. */
const firstInvalidStep = (
  errors: FieldErrors<PlanFormValues>
): EditableStepId | undefined => {
  if (errors.name != null || errors.description != null) {
    return DETAILS_STEP_ID;
  }
  return errors.stages != null ? STAGES_STEP_ID : undefined;
};

/**
 * The plan wizard's form, from one open: values start from the plan (or one
 * empty stage) and survive refetches of it. It owns the stage list, the
 * validity of each editable step, the draft's skills query and the submit.
 * `onSaved` runs after a save.
 */
export const usePlanWizardForm = ({
  plan,
  onSaved,
}: {
  plan: MigrationPlan | null;
  onSaved: () => void;
}) => {
  const { t } = useTranslation();
  const { pushNotification } = React.useContext(NotificationsContext);
  const isEdit = plan != null;
  const agentsAndModels = useLoadedAgentsAndModels();
  // Only a new plan's name is checked against the other plans.
  const plansQuery = useFetchMigrationPlans({ enabled: !isEdit });
  const arePlansLoaded =
    isEdit || (!plansQuery.isLoading && plansQuery.fetchError == null);
  // Names the server said are taken, so the check keeps rejecting them.
  const [takenNames, setTakenNames] = React.useState<string[]>([]);

  // The query's list is a new empty array on each render until it loads (and
  // always on edit): one stable empty list keeps the schemas memoized.
  const migrationPlans = plansQuery.isSuccess
    ? plansQuery.migrationPlans
    : NO_PLANS;
  const schemas = React.useMemo(
    () =>
      planFormSchemas(t, {
        isEdit,
        plans: [...migrationPlans, ...takenNames.map((name) => ({ name }))],
      }),
    [t, isEdit, migrationPlans, takenNames]
  );

  const form = useForm<PlanFormValues>({
    defaultValues: toFormValues(plan),
    resolver: yupResolver(schemas.form),
    mode: "all",
  });
  const { control, handleSubmit, trigger, getFieldState, setValue } = form;
  const stageFields = useFieldArray({
    control,
    name: "stages",
    keyName: "formKey",
  });

  // A name typed while the plans loaded is checked once they arrive. A name
  // the server refused keeps its error until it is edited: the refetch after
  // a failed create must not clear it.
  React.useEffect(() => {
    const { isDirty, error } = getFieldState("name");
    if (arePlansLoaded && isDirty && error?.type !== "server") {
      void trigger("name");
    }
  }, [arePlansLoaded, migrationPlans, getFieldState, trigger]);

  const [name, description, stages, excludedSkillIds] = useWatch({
    control,
    name: ["name", "description", "stages", "excludedSkillIds"],
  });
  const values: PlanFormValues = {
    name,
    description,
    stages,
    excludedSkillIds,
  };

  // A new stage opens and a saved one starts closed; a toggle flips that.
  const [toggledStageKeys, setToggledStageKeys] = React.useState<string[]>([]);
  const isStageExpanded = (index: number) => {
    const field = stageFields.fields[index];
    return (field.id == null) !== toggledStageKeys.includes(field.formKey);
  };
  const toggleStage = (formKey: string) =>
    setToggledStageKeys((keys) =>
      keys.includes(formKey)
        ? keys.filter((key) => key !== formKey)
        : [...keys, formKey]
    );
  const addStage = () => stageFields.append(newStage());
  const moveStage = (index: number, destination: number) => {
    if (destination >= 0 && destination < stageFields.fields.length) {
      stageFields.move(index, destination);
    }
  };
  const removeStage = (index: number) => stageFields.remove(index);

  // The draft's skills come from the server. The request holds only what
  // decides the skills, not the exclusions: the checkboxes read the form, so
  // clearing one refetches nothing. Archetype and target profile skills come
  // from the target profiles that use the plan: an edit previews with them,
  // a new plan has none. The query is keyed by the request's content, so
  // typing a stage name refetches nothing either.
  const skillsRequest: ResolvePlanSkillsRequest = {
    stages: stages.flatMap((stage) =>
      stage.agentId != null ? [{ agent: { id: stage.agentId } }] : []
    ),
    targetProfiles: (plan?.migrationPaths ?? []).map(({ targetProfile }) => ({
      id: targetProfile.id,
    })),
  };
  const skillsQuery = useResolvePlanSkills(skillsRequest, {
    enabled: capabilities.planSkillResolve,
  });
  // The request's stages by position, numbered and named as in the form.
  const stageTitles: DraftStageTitle[] = stages.flatMap((stage, index) =>
    stage.agentId != null ? [{ order: index + 1, name: stage.name.trim() }] : []
  );
  const setSkillIncluded = (skill: EntityRef, included: boolean) =>
    setValue(
      "excludedSkillIds",
      included
        ? excludedSkillIds.filter((id) => id !== skill.id)
        : [...excludedSkillIds.filter((id) => id !== skill.id), skill.id],
      { shouldDirty: true }
    );

  // A saved stage agent is only confirmed once its options load.
  const isDetailsValid = arePlansLoaded && schemas.details.isValidSync(values);
  const isStagesValid =
    agentsAndModels.agents != null && schemas.stages.isValidSync(values);
  // Editing can open Review directly: it cannot state names it has not loaded.
  const areOptionsLoaded = arePlansLoaded && agentsAndModels.agents != null;

  // The step that blocked the last submit, and the step a failed create
  // sends the user back to.
  const [invalidStepId, setInvalidStepId] = React.useState<EditableStepId>();
  const [requestedStepId, setRequestedStepId] =
    React.useState<EditableStepId>();

  const clearRequestedStep = React.useCallback(
    () => setRequestedStepId(undefined),
    []
  );

  const onError = (error: AxiosError) => {
    const nameError = isEdit ? undefined : planNameErrorOf(error);
    if (nameError != null) {
      if (nameError.kind === "taken") {
        setTakenNames((names) => [...names, form.getValues("name")]);
      }
      form.setError("name", {
        type: "server",
        message:
          nameError.kind === "taken"
            ? t("agentic.plan.validation.nameDuplicate")
            : t("agentic.plan.validation.nameRejected", {
                detail: nameError.detail,
              }),
      });
      setRequestedStepId(DETAILS_STEP_ID);
      return;
    }
    pushNotification({ title: getAxiosErrorMessage(error), variant: "danger" });
  };
  const { mutate: createPlan, isPending: isCreating } =
    useCreateMigrationPlanMutation(onSaved, onError);
  const { mutate: updatePlan, isPending: isUpdating } =
    useUpdateMigrationPlanMutation(onSaved, onError);

  const submitPlan = (formValues: PlanFormValues) => {
    setInvalidStepId(undefined);
    const resolvedSkills =
      planSkillsState(skillsQuery) === "ready" &&
      skillsQuery.skillsByStage != null
        ? draftSkills(skillsQuery.skillsByStage)
        : undefined;
    const request = toPlanRequest(formValues, plan, resolvedSkills, {
      descriptions: capabilities.entityDescriptions,
      exclusions: capabilities.skillExclusions,
    });
    if (plan != null) {
      updatePlan({ ...request, id: plan.id });
    } else {
      createPlan(request);
    }
  };
  const submit = () =>
    void handleSubmit(submitPlan, (invalid) =>
      setInvalidStepId(firstInvalidStep(invalid) ?? DETAILS_STEP_ID)
    )();

  return {
    control,
    values,
    agentsAndModels,
    plansQuery,
    stageFields: stageFields.fields,
    isStageExpanded,
    toggleStage,
    addStage,
    moveStage,
    removeStage,
    skillsQuery,
    stageTitles,
    setSkillIncluded,
    isDetailsValid,
    isStagesValid,
    areOptionsLoaded,
    invalidStepId,
    requestedStepId,
    clearRequestedStep,
    isSaving: isCreating || isUpdating,
    submit,
  };
};
