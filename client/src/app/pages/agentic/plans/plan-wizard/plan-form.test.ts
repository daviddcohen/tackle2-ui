import { AxiosError, AxiosHeaders } from "axios";
import { TFunction } from "i18next";
import { ValidationError } from "yup";

import { MigrationPlan } from "@app/agentic";
import { toAgenticError } from "@app/api/rest/agentic/errors";

import {
  PlanFormValues,
  isDuplicatePlanName,
  planFormSchemas,
  planNameErrorOf,
  toFormValues,
  toPlanRequest,
} from "./plan-form";

const t = ((key: string) => key) as unknown as TFunction;

const plan = {
  id: "2",
  name: "Spring Boot to Quarkus",
  description: "Moves services.",
  stages: [
    {
      id: "5",
      name: "Migrate",
      agent: { id: "2", name: "Code Migrator" },
      instructions: "",
      requiresApproval: false,
      order: 2,
    },
    {
      id: "4",
      name: "Analyze",
      agent: { id: "1", name: "Migration Proposal Agent" },
      instructions: "Analyze it",
      requiresApproval: true,
      order: 1,
    },
  ],
  excludedSkills: [{ id: "9", name: "EJB" }],
} as unknown as MigrationPlan;

const plans = [
  { id: "1", name: "Java EE to Quarkus" },
  { id: "2", name: "Spring Boot to Quarkus" },
];

const values = (overrides: Partial<PlanFormValues> = {}): PlanFormValues => ({
  name: "  New plan ",
  description: "  About it. ",
  stages: [
    {
      name: "Migrate",
      agentId: "2",
      instructions: "Do it",
      requiresApproval: false,
    },
  ],
  excludedSkillIds: [],
  ...overrides,
});

const allFeatures = { descriptions: true, exclusions: true };

const errorMessages = (run: () => unknown) => {
  try {
    run();
    return [];
  } catch (error) {
    if (error instanceof ValidationError) return error.errors;
    throw error;
  }
};

describe("isDuplicatePlanName", () => {
  it("compares resource names, so case, spaces and punctuation do not matter", () => {
    expect(isDuplicatePlanName("Java EE to Quarkus", plans)).toBe(true);
    expect(isDuplicatePlanName("  java ee TO quarkus ", plans)).toBe(true);
    expect(isDuplicatePlanName("java-ee-to-quarkus!", plans)).toBe(true);
    expect(isDuplicatePlanName("Java EE to Quarkus 3", plans)).toBe(false);
  });

  it("does not count the plan itself", () => {
    expect(isDuplicatePlanName("Spring Boot to Quarkus", plans, "2")).toBe(
      false
    );
    expect(isDuplicatePlanName("Java EE to Quarkus", plans, "2")).toBe(true);
  });

  it("also compares with each plan's id, the resource name on the Hub", () => {
    // A display name need not give its plan's resource name.
    const hubPlans = [{ id: "java-ee-to-quarkus", name: "Java EE -> Quarkus" }];
    expect(isDuplicatePlanName("Java EE to Quarkus", hubPlans)).toBe(true);
    expect(isDuplicatePlanName("Java EE Quarkus", hubPlans)).toBe(true);
    expect(isDuplicatePlanName("Java EE to Quarkus 3", hubPlans)).toBe(false);
    expect(
      isDuplicatePlanName("Java EE to Quarkus", hubPlans, "java-ee-to-quarkus")
    ).toBe(false);
  });

  it("does not match a name with no letters or digits", () => {
    expect(isDuplicatePlanName("!!!", [{ name: "???" }])).toBe(false);
  });
});

describe("planFormSchemas", () => {
  const create = planFormSchemas(t, { isEdit: false, plans });

  it("requires a new plan's name, at most 120 characters, not taken", () => {
    expect(
      errorMessages(() => create.details.validateSync(values({ name: " " })))
    ).toEqual(["agentic.plan.validation.nameRequired"]);
    expect(
      errorMessages(() =>
        create.details.validateSync(values({ name: "a".repeat(121) }))
      )
    ).toEqual(["agentic.plan.validation.nameMaximum"]);
    expect(
      errorMessages(() =>
        create.details.validateSync(values({ name: "JAVA-EE to quarkus" }))
      )
    ).toEqual(["agentic.plan.validation.nameDuplicate"]);
    expect(create.details.isValidSync(values())).toBe(true);
  });

  it("requires a letter or a digit in a new plan's name", () => {
    // The Hub builds the plan's resource name from them.
    expect(
      errorMessages(() => create.details.validateSync(values({ name: "!!!" })))
    ).toEqual(["agentic.plan.validation.nameNoLetters"]);
    expect(create.details.isValidSync(values({ name: "Plan 2!" }))).toBe(true);
  });

  it("does not check the name of an edit", () => {
    const edit = planFormSchemas(t, { isEdit: true, plans });
    expect(
      edit.details.isValidSync(values({ name: "Java EE to Quarkus" }))
    ).toBe(true);
  });

  it("limits the description to 500 characters", () => {
    expect(
      errorMessages(() =>
        create.details.validateSync(values({ description: "a".repeat(501) }))
      )
    ).toEqual(["agentic.plan.validation.descriptionMaximum"]);
  });

  it("requires at least one stage, each with a name and an agent", () => {
    expect(create.stages.isValidSync(values())).toBe(true);
    expect(create.stages.isValidSync(values({ stages: [] }))).toBe(false);
    const [stage] = values().stages;
    expect(
      errorMessages(() =>
        create.stages.validateSync(
          values({ stages: [{ ...stage, name: " " }] })
        )
      )
    ).toEqual(["agentic.plan.validation.stageNameRequired"]);
    expect(
      create.stages.isValidSync(
        values({ stages: [{ ...stage, agentId: null }] })
      )
    ).toBe(false);
  });

  it("validates each step's fields only", () => {
    expect(create.stages.isValidSync(values({ name: "" }))).toBe(true);
    expect(create.details.isValidSync(values({ stages: [] }))).toBe(true);
    expect(create.form.isValidSync(values({ stages: [] }))).toBe(false);
  });
});

describe("toFormValues", () => {
  it("starts a new plan with one empty stage", () => {
    expect(toFormValues(null)).toEqual({
      name: "",
      description: "",
      stages: [
        { name: "", agentId: null, instructions: "", requiresApproval: false },
      ],
      excludedSkillIds: [],
    });
  });

  it("takes a plan's values, stages in order", () => {
    expect(toFormValues(plan)).toEqual({
      name: "Spring Boot to Quarkus",
      description: "Moves services.",
      stages: [
        {
          id: "4",
          name: "Analyze",
          agentId: "1",
          instructions: "Analyze it",
          requiresApproval: true,
        },
        {
          id: "5",
          name: "Migrate",
          agentId: "2",
          instructions: "",
          requiresApproval: false,
        },
      ],
      excludedSkillIds: ["9"],
    });
  });
});

describe("toPlanRequest", () => {
  it("creates with the trimmed name and description and id-only agents", () => {
    expect(toPlanRequest(values(), null, undefined, allFeatures)).toEqual({
      name: "New plan",
      description: "About it.",
      stages: [
        {
          id: undefined,
          name: "Migrate",
          agent: { id: "2" },
          instructions: "Do it",
          requiresApproval: false,
        },
      ],
    });
  });

  it("keeps the plan's name on edit, and existing stage ids", () => {
    const request = toPlanRequest(
      { ...toFormValues(plan), name: "Renamed" },
      plan,
      undefined,
      allFeatures
    );
    expect(request.name).toBe("Spring Boot to Quarkus");
    expect(request.stages.map((stage) => stage.id)).toEqual(["4", "5"]);
  });

  it("leaves out a stage without an agent", () => {
    const [stage] = values().stages;
    const request = toPlanRequest(
      values({ stages: [stage, { ...stage, agentId: null }] }),
      null,
      undefined,
      allFeatures
    );
    expect(request.stages).toHaveLength(1);
  });

  it("sends only exclusions of skills in the latest resolution", () => {
    const request = toPlanRequest(
      values({ excludedSkillIds: ["1", "77"] }),
      null,
      [{ id: "1", name: "Jakarta" }],
      allFeatures
    );
    expect(request.excludedSkills).toEqual([{ id: "1" }]);
  });

  it("sends the exclusions as they are without a resolution", () => {
    const request = toPlanRequest(
      values({ excludedSkillIds: ["77"] }),
      null,
      undefined,
      allFeatures
    );
    expect(request.excludedSkills).toEqual([{ id: "77" }]);
  });

  it("sends exclusions only when there are some now or the plan had some", () => {
    expect(toPlanRequest(values(), null, [], allFeatures)).not.toHaveProperty(
      "excludedSkills"
    );
    expect(
      toPlanRequest(
        { ...toFormValues(plan), excludedSkillIds: [] },
        plan,
        [],
        allFeatures
      ).excludedSkills
    ).toEqual([]);
  });

  it("sends no description and no exclusions when the server stores none", () => {
    const request = toPlanRequest(
      values({ excludedSkillIds: ["77"] }),
      plan,
      undefined,
      { descriptions: false, exclusions: false }
    );
    expect(request.description).toBe("");
    expect(request).not.toHaveProperty("excludedSkills");
  });
});

describe("planNameErrorOf", () => {
  const responseError = (status: number, data: unknown) =>
    new AxiosError("Request failed", "ERR_BAD_RESPONSE", undefined, undefined, {
      status,
      statusText: "",
      data,
      headers: {},
      config: { headers: new AxiosHeaders() },
    });
  // As the REST layer classifies the Hub's answer.
  const hubError = (error: string) =>
    toAgenticError(responseError(500, { error }), { "spec.stages": "stages" });

  it("reads a taken name from a classified AlreadyExists", () => {
    expect(
      planNameErrorOf(
        hubError(
          'agentworkflows.konveyor.io "java-ee-to-quarkus" already exists'
        )
      )
    ).toEqual({ kind: "taken" });
  });

  it("reads a refused name, with the server's explanation, from a classified Invalid on the name", () => {
    expect(
      planNameErrorOf(
        hubError(
          'AgentWorkflow.konveyor.io "Bad_Name" is invalid: metadata.name: Invalid value: "Bad_Name": a lowercase RFC 1123 subdomain must consist of lower case alphanumeric characters'
        )
      )
    ).toEqual({
      kind: "invalid",
      detail:
        "a lowercase RFC 1123 subdomain must consist of lower case alphanumeric characters",
    });
  });

  it("leaves an Invalid on another field, and other failures, to the toast", () => {
    expect(
      planNameErrorOf(
        hubError(
          'AgentWorkflow.konveyor.io "plan" is invalid: spec.stages[0].agent: Required value'
        )
      )
    ).toBeUndefined();
    expect(planNameErrorOf(hubError("internal error"))).toBeUndefined();
    expect(planNameErrorOf(new Error("already exists"))).toBeUndefined();
    expect(planNameErrorOf(undefined)).toBeUndefined();
  });

  it("reads a taken name from an unclassified error too: a 409 or the Hub's message", () => {
    expect(planNameErrorOf(responseError(409, undefined))).toEqual({
      kind: "taken",
    });
    expect(
      planNameErrorOf(
        responseError(500, {
          error:
            'agentworkflows.konveyor.io "java-ee-to-quarkus" already exists',
        })
      )
    ).toEqual({ kind: "taken" });
    expect(
      planNameErrorOf(responseError(500, { error: "internal error" }))
    ).toBeUndefined();
    expect(planNameErrorOf(responseError(500, "already exists"))).toBe(
      undefined
    );
  });
});
