import { isAxiosError } from "axios";
import { TFunction } from "i18next";
import { array, boolean, object, string } from "yup";

import {
  EntityId,
  EntityRef,
  MigrationPlan,
  MigrationPlanRequest,
  agenticErrorReason,
  isAgenticRequestError,
  planStagesInOrder,
  toResourceName,
} from "@app/agentic";

/** One stage in the wizard; its number is its position. */
export interface StageFormValues {
  /** Server id of an existing stage; undefined for a stage added in the form. */
  id?: EntityId;
  name: string;
  agentId: EntityId | null;
  instructions: string;
  requiresApproval: boolean;
}

export interface PlanFormValues {
  name: string;
  description: string;
  stages: StageFormValues[];
  /** Skills excluded from every stage; kept when the stages change. */
  excludedSkillIds: EntityId[];
}

export const NAME_MAX_LENGTH = 120;
export const DESCRIPTION_MAX_LENGTH = 500;

export const newStage = (): StageFormValues => ({
  name: "",
  agentId: null,
  instructions: "",
  requiresApproval: false,
});

/** The form's starting values: the plan's, or one empty stage for a new plan. */
export const toFormValues = (plan: MigrationPlan | null): PlanFormValues =>
  plan != null
    ? {
        name: plan.name,
        description: plan.description,
        stages: planStagesInOrder(plan).map((stage) => ({
          id: stage.id,
          name: stage.name,
          agentId: stage.agent?.id ?? null,
          instructions: stage.instructions,
          requiresApproval: stage.requiresApproval,
        })),
        excludedSkillIds: (plan.excludedSkills ?? []).map((skill) => skill.id),
      }
    : { name: "", description: "", stages: [newStage()], excludedSkillIds: [] };

/**
 * True when `value` gives the same resource name as another plan's name
 * ("Java EE to Quarkus" and "java-ee-to-quarkus!" are one name on the Hub),
 * or as its id: on the Hub the id is the resource name, which a display
 * name need not give. The plan `ownId` names is not another plan.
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
  /** An edit keeps the plan's name: it is not validated. */
  isEdit: boolean;
  /** The names a new plan's name must not match (the loaded plans). */
  plans: readonly { id?: EntityId; name: string }[];
}

/**
 * The form's schema, and the parts each editable step validates: the
 * wizard's Next follows them.
 */
export const planFormSchemas = (
  t: TFunction,
  { isEdit, plans }: PlanFormSchemaOptions
) => {
  const detailsFields = {
    name: isEdit
      ? string().defined()
      : string()
          .trim()
          .required(t("agentic.plan.validation.nameRequired"))
          .max(NAME_MAX_LENGTH, t("agentic.plan.validation.nameMaximum"))
          // The Hub names the plan from its letters and digits.
          .test(
            "resource-name",
            t("agentic.plan.validation.nameNoLetters"),
            (value) => value == null || toResourceName(value) !== ""
          )
          .test(
            "duplicate-name",
            t("agentic.plan.validation.nameDuplicate"),
            (value) => !isDuplicatePlanName(value, plans)
          ),
    description: string()
      .defined()
      .max(
        DESCRIPTION_MAX_LENGTH,
        t("agentic.plan.validation.descriptionMaximum")
      ),
  };
  const stagesFields = {
    stages: array()
      .of(
        object({
          id: string().optional(),
          name: string()
            .trim()
            .required(t("agentic.plan.validation.stageNameRequired")),
          agentId: string().nullable().required(),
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
    }),
  };
};

/** What the server stores of a plan besides its stages. */
export interface PlanRequestFeatures {
  /** The server stores plan descriptions. */
  descriptions: boolean;
  /** The server stores skill exclusions. */
  exclusions: boolean;
}

/**
 * The create or update request for the form's values. An edit keeps the
 * plan's name. Server-owned fields (ids of new stages, effective skills,
 * impact) are not sent; existing stages keep their ids so plan runs stay
 * linked. `resolvedSkills` is the draft's latest resolution (undefined while
 * it loads or failed): only exclusions of skills in it are sent, so none
 * pile up unseen; without one they are sent as they are. Exclusions are sent
 * when there are some, or when the plan had some (an empty list drops the
 * stored ones on a server that merges updates). Without `descriptions` the
 * description is empty; without `exclusions` none are sent.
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
    name: plan != null ? plan.name : values.name.trim(),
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
    ...(sendsExclusions
      ? { excludedSkills: excludedSkills.map((id) => ({ id })) }
      : {}),
  };
};

/** What a failed create says about the Name field. */
export type PlanNameError =
  | { kind: "taken" }
  | { kind: "invalid"; detail: string };

/**
 * What a failed create says about the Name field: the name is taken, or the
 * server refused it, with its explanation. Undefined for any other failure,
 * which the wizard shows as a toast.
 */
export const planNameErrorOf = (error: unknown): PlanNameError | undefined => {
  const reason = agenticErrorReason(error) ?? unclassifiedReason(error);
  if (reason === "AlreadyExists") {
    return { kind: "taken" };
  }
  if (
    reason === "Invalid" &&
    isAgenticRequestError(error) &&
    error.field === "name"
  ) {
    return { kind: "invalid", detail: error.detail };
  }
  return undefined;
};

// Remove once plan calls are classified by hubCall: until then a failed plan
// request is the plain AxiosError, and only a taken name is read from it (a
// 409, or the Hub's 500 with the Kubernetes AlreadyExists message).
const unclassifiedReason = (error: unknown): "AlreadyExists" | undefined => {
  if (!isAxiosError(error) || error.response == null) {
    return undefined;
  }
  const { status, data } = error.response;
  if (status === 409) {
    return "AlreadyExists";
  }
  const message =
    typeof data === "object" && data != null && "error" in data
      ? data.error
      : undefined;
  return typeof message === "string" && /already exists/i.test(message)
    ? "AlreadyExists"
    : undefined;
};
