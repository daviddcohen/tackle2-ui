import { AxiosError, AxiosHeaders } from "axios";
import { TFunction } from "i18next";
import { ValidationError } from "yup";

import { EntityRef, MigrationPlan } from "@app/agentic";

import {
  PlanFormValues,
  planFormSchemas,
  planNameErrorOf,
  toFormValues,
  toPlanRequest,
  toPlanUpdate,
} from "./plan-form";

const t = ((key: string) => key) as unknown as TFunction;

const stage = {
  name: "Migrate",
  agentId: "2",
  instructions: "",
  requiresApproval: false,
};
const values: PlanFormValues = {
  name: "New plan",
  description: "",
  stages: [stage],
  excludedSkillIds: [],
  targetProfileIds: [],
};

/** What the form says about `changes`, on a rename of the plan `own`. */
const errorsOf = (changes: Partial<PlanFormValues>) => {
  const { form } = planFormSchemas(t, {
    isNameReadOnly: false,
    plans: [
      { id: "own", name: "Own plan" },
      { id: "java-ee-to-quarkus", name: "Java EE -> Quarkus" },
    ],
    ownId: "own",
  });
  try {
    form.validateSync({ ...values, ...changes });
    return [];
  } catch (error) {
    if (error instanceof ValidationError) return error.errors;
    throw error;
  }
};

describe("the plan form", () => {
  it.each<[string, Partial<PlanFormValues>, string]>([
    ["no name", { name: " " }, "plan.validation.nameRequired"],
    ["a long name", { name: "a".repeat(121) }, "common.nameMaximum"],
    // The plan's id is made from the Latin letters and digits.
    ["no Latin letter", { name: "移行計画" }, "common.nameNoLetters"],
    [
      "a taken id",
      { name: "Java EE to Quarkus" },
      "plan.validation.nameDuplicate",
    ],
    [
      "a long description",
      { description: "a".repeat(501) },
      "common.descriptionMaximum",
    ],
    [
      "a stage without a name",
      { stages: [{ ...stage, name: "" }] },
      "plan.validation.stageNameRequired",
    ],
    [
      "a stage without a Latin letter",
      { stages: [{ ...stage, name: "移行" }] },
      "common.nameNoLetters",
    ],
  ])("refuses %s", (_, changes, message) => {
    expect(errorsOf(changes)).toEqual([`agentic.${message}`]);
  });

  it("refuses a stage without an agent, and a plan without stages", () => {
    expect(errorsOf({ stages: [{ ...stage, agentId: null }] })).toHaveLength(1);
    expect(errorsOf({ stages: [] })).toHaveLength(1);
  });

  it("takes the plan's own name, and a saved stage's name as it is", () => {
    expect(
      errorsOf({
        name: "Own plan",
        stages: [{ ...stage, id: "1", name: "移行" }],
      })
    ).toEqual([]);
  });

  it("saves only what the user changed, and the exclusions with the stages that store them", () => {
    const plan = {
      id: "own",
      name: "Own plan",
      description: "",
      stages: [{ ...stage, id: "1", agent: { id: "2", name: "Planner" } }],
      excludedSkills: [{ id: "9", name: "EJB to CDI" }],
    } as unknown as MigrationPlan;
    const features = { descriptions: true, exclusions: true };
    const update = (
      changes: Partial<PlanFormValues>,
      resolvedSkills?: EntityRef[]
    ) =>
      toPlanUpdate(
        toPlanRequest(
          { ...toFormValues(plan), ...changes },
          plan,
          resolvedSkills,
          features
        ),
        plan,
        resolvedSkills,
        features
      );
    expect(update({ description: "New." })).toEqual({ description: "New." });
    // No stage gets the excluded skill any more.
    expect(update({ description: "New." }, [])).toEqual({
      description: "New.",
    });
    expect(
      update({ stages: [{ ...stage, id: "1", name: "Renamed" }] })
    ).toEqual({
      stages: [expect.objectContaining({ name: "Renamed" })],
      excludedSkills: [{ id: "9" }],
    });
  });

  it("reads why the Hub refused a name, and leaves other errors to the toast", () => {
    const nameErrorOf = (error: string) =>
      planNameErrorOf(
        new AxiosError("", "ERR_BAD_RESPONSE", undefined, undefined, {
          status: 500,
          statusText: "",
          data: { error },
          headers: {},
          config: { headers: new AxiosHeaders() },
        })
      );
    const invalid = 'AgentWorkflow.konveyor.io "Bad_Name" is invalid: ';
    expect(
      nameErrorOf(
        `${invalid}metadata.name: Invalid value: "Bad_Name": must be lower case`
      )
    ).toEqual({ kind: "invalid", detail: "must be lower case" });
    expect(
      nameErrorOf(`${invalid}spec.stages[0].agent: Required value`)
    ).toBeUndefined();
  });
});
