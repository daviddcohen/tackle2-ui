import { TFunction } from "i18next";
import { isEqual, pickBy } from "lodash-es";
import { array, boolean, object, string } from "yup";

import {
  EntityId,
  EntityRef,
  MigrationPlan,
  MigrationPlanRequest,
  planStagesInOrder,
  readAgenticError,
  toResourceName,
} from "@app/agentic";

export interface StageFormValues {
  /** Undefined for a stage that was added in the form. */
  id?: EntityId;
  name: string;
  agentId: EntityId | null;
  /** This name shows when the agents list lacks the agent. */
  agentName?: string;
  instructions: string;
  requiresApproval: boolean;
}

export interface PlanFormValues {
  name: string;
  description: string;
  stages: StageFormValues[];
  /** The exclusions stay when the stages change. */
  excludedSkillIds: EntityId[];
  /** The target profiles that are ticked. */
  targetProfileIds: string[];
}

export const NAME_MAX_LENGTH = 120;
export const DESCRIPTION_MAX_LENGTH = 500;

export const newStage = (): StageFormValues => ({
  name: "",
  agentId: null,
  instructions: "",
  requiresApproval: false,
});

export const toFormValues = (plan: MigrationPlan | null): PlanFormValues =>
  plan != null
    ? {
        name: plan.name,
        description: plan.description,
        stages: planStagesInOrder(plan).map((stage) => ({
          id: stage.id,
          name: stage.name,
          agentId: stage.agent?.id ?? null,
          agentName: stage.agent?.name,
          instructions: stage.instructions,
          requiresApproval: stage.requiresApproval,
        })),
        excludedSkillIds: (plan.excludedSkills ?? []).map((skill) => skill.id),
        targetProfileIds: (plan.migrationPaths ?? []).map(({ targetProfile }) =>
          String(targetProfile.id)
        ),
      }
    : {
        name: "",
        description: "",
        stages: [newStage()],
        excludedSkillIds: [],
        targetProfileIds: [],
      };

/**
 * The UI makes a plan's id from the Latin letters and digits of its name, so
 * "Java EE to Quarkus" and "java-ee-to-quarkus!" would get the same id.
 */
export const isDuplicatePlanName = (
  value: string | undefined,
  plans: readonly { id?: EntityId; name: string }[],
  ownId?: EntityId
) => {
  const resourceName = toResourceName(value ?? "");
  return (
    resourceName !== "" &&
    plans.some(
      (other) =>
        (ownId == null || other.id !== ownId) &&
        (toResourceName(other.name) === resourceName ||
          (other.id != null && String(other.id) === resourceName))
    )
  );
};

export interface PlanFormSchemaOptions {
  isNameReadOnly: boolean;
  plans: readonly { id?: EntityId; name: string }[];
  ownId?: EntityId;
}

/** The wizard's Next follows the part of the schema that its step edits. */
export const planFormSchemas = (
  t: TFunction,
  { isNameReadOnly, plans, ownId }: PlanFormSchemaOptions
) => {
  const detailsFields = {
    name: isNameReadOnly
      ? string().defined()
      : string()
          .trim()
          .required(t("agentic.plan.validation.nameRequired"))
          .max(NAME_MAX_LENGTH, ({ max }) =>
            t("agentic.common.nameMaximum", { max })
          )
          .test(
            "resource-name",
            t("agentic.common.nameNoLetters"),
            (value) => value == null || toResourceName(value) !== ""
          )
          .test(
            "duplicate-name",
            t("agentic.plan.validation.nameDuplicate"),
            (value) => !isDuplicatePlanName(value, plans, ownId)
          ),
    description: string()
      .defined()
      .max(DESCRIPTION_MAX_LENGTH, ({ max }) =>
        t("agentic.common.descriptionMaximum", { max })
      ),
  };
  const stagesFields = {
    stages: array()
      .of(
        object({
          id: string().optional(),
          name: string()
            .trim()
            .required(t("agentic.plan.validation.stageNameRequired"))
            // A saved stage already has a name that the Hub accepts.
            .test(
              "resource-name",
              t("agentic.common.nameNoLetters"),
              (value, { parent }) =>
                value == null ||
                parent.id != null ||
                toResourceName(value) !== ""
            ),
          agentId: string().nullable().required(),
          agentName: string().optional(),
          instructions: string().defined(),
          requiresApproval: boolean().required(),
        })
      )
      .min(1)
      .required(),
  };
  return {
    details: object(detailsFields),
    stages: object(stagesFields),
    form: object({
      ...detailsFields,
      ...stagesFields,
      excludedSkillIds: array().of(string().required()).required(),
      targetProfileIds: array().of(string().required()).required(),
    }),
  };
};

export interface PlanRequestFeatures {
  /** The Hub stores descriptions and display names. */
  descriptions: boolean;
  exclusions: boolean;
}

/**
 * Exclusions of skills that no stage gets any more are dropped, once the skills
 * are known (`resolvedSkills`). An empty list is sent when the plan had
 * exclusions, because a field that is left out stays as the Hub has it.
 */
export const toPlanRequest = (
  values: PlanFormValues,
  plan: MigrationPlan | null,
  resolvedSkills: EntityRef[] | undefined,
  features: PlanRequestFeatures
): MigrationPlanRequest => {
  const excludedSkills =
    resolvedSkills != null
      ? values.excludedSkillIds.filter((id) =>
          resolvedSkills.some((skill) => skill.id === id)
        )
      : values.excludedSkillIds;
  const sendsExclusions =
    features.exclusions &&
    (excludedSkills.length > 0 || (plan?.excludedSkills ?? []).length > 0);
  return {
    name:
      plan != null && !features.descriptions ? plan.name : values.name.trim(),
    description: features.descriptions ? values.description.trim() : "",
    stages: values.stages.flatMap((stage) =>
      stage.agentId != null
        ? [
            {
              id: stage.id,
              name: stage.name,
              agent: { id: stage.agentId },
              instructions: stage.instructions,
              requiresApproval: stage.requiresApproval,
            },
          ]
        : []
    ),
    excludedSkills: sendsExclusions
      ? excludedSkills.map((id) => ({ id }))
      : undefined,
  };
};

/**
 * Only what the user changed is saved, so that another user's change to the
 * rest stays. Each stage stores the exclusions, so changed stages take them
 * along.
 */
export const toPlanUpdate = (
  request: MigrationPlanRequest,
  plan: MigrationPlan,
  resolvedSkills: EntityRef[] | undefined,
  features: PlanRequestFeatures
): Partial<MigrationPlanRequest> => {
  const opened = toPlanRequest(
    toFormValues(plan),
    plan,
    resolvedSkills,
    features
  );
  return pickBy(
    request,
    (value, field) =>
      !isEqual(value, opened[field as keyof MigrationPlanRequest]) ||
      (field === "excludedSkills" && !isEqual(request.stages, opened.stages))
  );
};

/** What a failed create says about the Name field. */
export type PlanNameError =
  { kind: "taken" } | { kind: "invalid"; detail: string };

/**
 * Undefined for a failure that is not about the name, which the wizard shows as
 * a toast.
 */
export const planNameErrorOf = (error: unknown): PlanNameError | undefined => {
  const failure = readAgenticError(error);
  if (failure?.reason === "AlreadyExists") return { kind: "taken" };
  if (failure?.reason === "Invalid" && failure.field === "name") {
    return { kind: "invalid", detail: failure.detail };
  }
  return undefined;
};
