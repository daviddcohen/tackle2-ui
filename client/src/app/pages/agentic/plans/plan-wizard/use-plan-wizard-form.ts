import * as React from "react";
import { yupResolver } from "@hookform/resolvers/yup";
import { AxiosError } from "axios";
import { useFieldArray, useForm, useWatch } from "react-hook-form";
import { useTranslation } from "react-i18next";

import {
  EntityId,
  EntityRef,
  MigrationPlan,
  ResolvePlanSkillsRequest,
} from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { NotificationsContext } from "@app/components/NotificationsContext";
import {
  TargetProfilePlanWrite,
  planSkillsState,
  useCreateMigrationPlanMutation,
  useFetchMigrationPlans,
  useResolvePlanSkills,
  useUpdateMigrationPlanMutation,
  useWriteTargetProfilePlansMutation,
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
  toPlanUpdate,
} from "./plan-form";
import { DraftStageTitle, draftSkills } from "./plan-skills";
import {
  toMigrationPath,
  useCanAssignTargetProfiles,
  useTargetProfileChoices,
} from "./target-profiles-field";

const NO_PLANS: MigrationPlan[] = [];

export const DETAILS_STEP_ID = "step-plan-details";
export const STAGES_STEP_ID = "step-stages";
export type EditableStepId = typeof DETAILS_STEP_ID | typeof STAGES_STEP_ID;

/**
 * `onSaved` runs when the plan and then its target profiles are written. It
 * gets the target profiles that could not be written, because the plan is saved
 * all the same.
 */
export const usePlanWizardForm = ({
  plan: currentPlan,
  onSaved,
}: {
  plan: MigrationPlan | null;
  onSaved: (failures: TargetProfilePlanWrite[]) => void;
}) => {
  const { t } = useTranslation();
  const { pushNotification } = React.useContext(NotificationsContext);
  // The plan as it was when the wizard opened: the save writes what the user
  // changed since, and not what another user did.
  const [plan] = React.useState(currentPlan);
  const isEdit = plan != null;
  const canAssignTargetProfiles = useCanAssignTargetProfiles();
  const targetProfiles = useTargetProfileChoices(plan, canAssignTargetProfiles);
  const savedTargetProfileIds = toFormValues(plan).targetProfileIds;
  const agentsAndModels = useLoadedAgentsAndModels();
  // Without display names the Hub cannot rename a plan.
  const isNameReadOnly = isEdit && !capabilities.entityDescriptions;
  const plansQuery = useFetchMigrationPlans({ enabled: !isNameReadOnly });
  // The plans read before still serve the name check after a failed refresh.
  const plansFetchError = plansQuery.isRefetchError
    ? null
    : plansQuery.fetchError;
  const arePlansLoaded =
    isNameReadOnly || (!plansQuery.isLoading && plansFetchError == null);
  // The names that the Hub refused as taken, so that the check keeps refusing
  // them.
  const [takenNames, setTakenNames] = React.useState<string[]>([]);

  // The query gives a new empty array on each render until it loads, which
  // would make a new schema each time.
  const hasPlans = plansQuery.isSuccess || plansQuery.isRefetchError;
  const migrationPlans = hasPlans ? plansQuery.migrationPlans : NO_PLANS;
  const schemas = React.useMemo(
    () =>
      planFormSchemas(t, {
        isNameReadOnly,
        plans: [...migrationPlans, ...takenNames.map((name) => ({ name }))],
        ownId: plan?.id,
      }),
    [t, isNameReadOnly, migrationPlans, takenNames, plan?.id]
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

  // A name typed while the plans loaded is checked when they arrive. A name
  // that the Hub refused keeps its error until the user edits it.
  React.useEffect(() => {
    const { isDirty, error } = getFieldState("name");
    if (arePlansLoaded && isDirty && error?.type !== "server") {
      void trigger("name");
    }
  }, [arePlansLoaded, migrationPlans, getFieldState, trigger]);

  const values = useWatch({ control }) as PlanFormValues;
  const { stages, excludedSkillIds, targetProfileIds } = values;

  // A new stage starts open and a saved one closed, and a toggle flips that.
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
  // The last move in words, for the live region of the Stages step.
  const [stageMoved, setStageMoved] = React.useState("");
  const moveStage = (index: number, destination: number) => {
    if (destination >= 0 && destination < stageFields.fields.length) {
      stageFields.move(index, destination);
      setStageMoved(
        t("agentic.plan.stageMoved", {
          stage:
            stages[index].name.trim() ||
            t("agentic.plan.stageNumber", { number: index + 1 }),
          number: destination + 1,
          total: stages.length,
        })
      );
    }
  };
  const removeStage = (index: number) => {
    stageFields.remove(index);
    setStageMoved("");
  };

  // While the plan that each profile uses is unknown, the save changes no
  // target profile.
  const pickedProfileIds = targetProfiles.isError
    ? savedTargetProfileIds
    : targetProfileIds;
  const profilesIn = (ids: string[], notIn: string[] = []) =>
    canAssignTargetProfiles
      ? targetProfiles.choices.filter(
          ({ id }) => ids.includes(id) && !notIn.includes(id)
        )
      : [];
  const addedTargetProfiles = profilesIn(
    pickedProfileIds,
    savedTargetProfileIds
  );
  const removedTargetProfiles = profilesIn(
    savedTargetProfileIds,
    pickedProfileIds
  );

  // The request leaves out the stage names and the exclusions. They do not
  // decide the skills, so a change to them reads nothing again.
  const skillsRequest: ResolvePlanSkillsRequest = {
    stages: stages.flatMap((stage) =>
      stage.agentId != null ? [{ agent: { id: stage.agentId } }] : []
    ),
    targetProfiles: capabilities.targetProfilePlans
      ? pickedProfileIds.map((id) => ({ id: Number(id) }))
      : undefined,
  };
  const skillsQuery = useResolvePlanSkills(skillsRequest);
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

  const isDetailsValid = arePlansLoaded && schemas.details.isValidSync(values);
  const isStagesValid =
    agentsAndModels.agents != null && schemas.stages.isValidSync(values);
  // An edit can open Review directly, so Save waits until the names that it
  // shows are read.
  const areOptionsLoaded = arePlansLoaded && agentsAndModels.agents != null;

  // After a save that invalid fields blocked, Review names the first step that
  // still holds one.
  const [wasSubmitBlocked, setWasSubmitBlocked] = React.useState(false);
  const invalidStepId: EditableStepId | undefined = !wasSubmitBlocked
    ? undefined
    : !isDetailsValid
      ? DETAILS_STEP_ID
      : !isStagesValid
        ? STAGES_STEP_ID
        : undefined;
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
  const { mutate: writePlans, isPending: isAssigning } =
    useWriteTargetProfilePlansMutation(onSaved);
  const writeTargetProfiles = (planId: EntityId) => {
    const writes = [
      ...removedTargetProfiles.map((choice) => ({
        path: toMigrationPath(choice),
        planId,
        removes: true,
      })),
      ...addedTargetProfiles.map((choice) => ({
        path: toMigrationPath(choice),
        planId,
      })),
    ];
    if (writes.length > 0) writePlans(writes);
    else onSaved([]);
  };
  // React Query calls the latest callback, so this keeps what Review showed
  // when the user pressed Save.
  const writeSubmittedProfiles = React.useRef(writeTargetProfiles);
  const { mutate: createPlan, isPending: isCreating } =
    useCreateMigrationPlanMutation(
      (created) => writeSubmittedProfiles.current(created.id),
      onError
    );
  const { mutate: updatePlan, isPending: isUpdating } =
    useUpdateMigrationPlanMutation(() => {
      if (plan != null) writeSubmittedProfiles.current(plan.id);
    }, onError);

  const isSaving = isCreating || isUpdating || isAssigning;

  const submitPlan = (formValues: PlanFormValues) => {
    setWasSubmitBlocked(false);
    writeSubmittedProfiles.current = writeTargetProfiles;
    // When the plan's target profiles could not be read, the skills that they
    // bring are missing from the query, so no exclusion is dropped.
    const areProfilesUnknown =
      capabilities.targetProfilePlans &&
      plan != null &&
      plan.migrationPaths == null;
    const resolvedSkills =
      !areProfilesUnknown &&
      planSkillsState(skillsQuery) === "ready" &&
      skillsQuery.skillsByStage != null
        ? draftSkills(skillsQuery.skillsByStage)
        : undefined;
    const features = {
      descriptions: capabilities.entityDescriptions,
      exclusions: capabilities.skillExclusions,
    };
    const request = toPlanRequest(formValues, plan, resolvedSkills, features);
    if (plan != null) {
      updatePlan({
        ...toPlanUpdate(request, plan, resolvedSkills, features),
        id: plan.id,
      });
    } else {
      createPlan(request);
    }
  };
  const submit = () =>
    void handleSubmit(submitPlan, () => setWasSubmitBlocked(true))();

  return {
    control,
    values,
    isNameReadOnly,
    agentsAndModels,
    plansQuery,
    plansFetchError,
    stageFields: stageFields.fields,
    isStageExpanded,
    toggleStage,
    addStage,
    moveStage,
    stageMoved,
    removeStage,
    skillsQuery,
    stageTitles,
    setSkillIncluded,
    isDetailsValid,
    isStagesValid,
    areOptionsLoaded,
    invalidStepId,
    // The other steps are closed while a save runs, so the move waits until it
    // ends.
    requestedStepId: isSaving ? undefined : requestedStepId,
    clearRequestedStep,
    isSaving,
    targetProfiles,
    canAssignTargetProfiles,
    // A saved profile that another user moved stays with that plan.
    pickedTargetProfiles: profilesIn(pickedProfileIds).filter(
      (choice) =>
        choice.otherPlan == null || addedTargetProfiles.includes(choice)
    ),
    addedTargetProfiles,
    removedTargetProfiles,
    submit,
  };
};

export type PlanWizardForm = ReturnType<typeof usePlanWizardForm>;
