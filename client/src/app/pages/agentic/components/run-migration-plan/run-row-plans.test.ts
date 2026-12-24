import { TFunction } from "i18next";

import {
  ApplicationMigrationPath,
  ApplicationMigrationView,
  MigrationPlan,
} from "@app/agentic";
import { englishT } from "@app/test-config/english-i18n";

import {
  RowPlanContext,
  RunAgainRun,
  defaultPlan,
  withEarlierRun,
  withOwnPlan,
} from "./run-row-plans";
import { RunRow } from "./run-rows";

const toPlan = (id: string, fields: Partial<MigrationPlan> = {}) => ({
  id,
  name: id,
  description: "",
  stages: [],
  ...fields,
});
const quarkus = toPlan("quarkus");
const lift = toPlan("lift");
const broken = toPlan("broken", {
  runBlocker: { kind: "noModel", agent: { id: "bare", name: "Bare" } },
});

const path = (id: number, planId: string): ApplicationMigrationPath => ({
  archetype: { id: 1, name: "Java EE" },
  targetProfile: { id, name: `Profile ${id}` },
  plan: { id: planId, name: planId },
});
const row: RunRow = {
  id: 1,
  name: "Billing",
  archetypes: [],
  status: "ready",
  sharesRepository: false,
  branch: "konveyor/x",
};

/** The context of `row`, its target profiles being `migrationPaths`. */
const contextWith = (
  migrationPaths: ApplicationMigrationPath[] | undefined,
  view: Partial<ApplicationMigrationView> = {}
): RowPlanContext => ({
  plans: [quarkus, lift, broken],
  migrationOf: () => ({
    configured: true,
    preflight: "ready",
    intervention: "none",
    stages: [],
    migrationPaths,
    ...view,
  }),
  preferredTargetProfiles: () => [],
  t: englishT as TFunction,
});

describe("the plan proposed for an application", () => {
  it("is never one that cannot run", () => {
    const context = contextWith([path(11, "broken")]);
    expect(
      defaultPlan(withOwnPlan(row, undefined, context), context)
    ).toBeUndefined();
  });
});

describe("withOwnPlan", () => {
  it('is not "Not configured" while its target profiles are unread', () => {
    expect(
      withOwnPlan(row, undefined, contextWith(undefined)).isNotConfigured
    ).toBeUndefined();
  });

  it("says what blocks the application before what blocks its plan", () => {
    const blocked: RunRow = { ...row, status: "blocked", reason: "no repo" };
    expect(withOwnPlan(blocked, broken, contextWith([])).reason).toBe(
      "no repo"
    );
  });

  it("is migrated only by the plan its latest run succeeded with", () => {
    const context = contextWith([], {
      planRunPlan: lift,
      runPhase: "Succeeded",
    });
    expect(withOwnPlan(row, lift, context).isMigrated).toBe(true);
    expect(withOwnPlan(row, quarkus, context).isMigrated).toBeUndefined();
  });
});

describe("withEarlierRun", () => {
  const profile32 = { id: 32, name: "Profile 32" };
  const rerun = (
    fields: Partial<RunAgainRun>,
    context = contextWith([path(12, "lift"), path(32, "lift")])
  ) =>
    withEarlierRun(row, { plan: lift, excludedSkills: [], ...fields }, context);

  it("uses the target profile the run used, or none where it used none", () => {
    expect(
      rerun({ targetProfile: profile32 }).targetProfile?.path?.targetProfile.id
    ).toBe(32);
    const none = rerun(
      { targetProfile: null },
      contextWith([path(12, "lift")])
    );
    expect(none.targetProfile?.candidates).toHaveLength(1);
    expect(none.targetProfile?.path).toBeUndefined();
  });

  it("is blocked, with why, by what can no longer run that way", () => {
    const reasonOf = (
      fields: Partial<RunAgainRun>,
      context?: RowPlanContext
    ) => {
      const { status, reason } = rerun(fields, context);
      return [status, reason];
    };
    expect(reasonOf({ plan: broken })).toEqual([
      "blocked",
      expect.stringMatching(/^broken cannot run/),
    ]);
    expect(
      reasonOf({ targetProfile: profile32 }, contextWith(undefined))
    ).toEqual(["blocked", "Target profiles could not be loaded"]);
  });
});
