import {
  ApplicationMigrationMap,
  ApplicationMigrationPath,
  ApplicationMigrationView,
  MigrationPlan,
} from "@app/agentic";
import { withCapabilities } from "@app/test-config/capabilities";
import { act, renderHook } from "@app/test-config/test-utils";

import { PlanChoice } from "./start-groups";
import {
  PreflightStateOptions,
  usePreflightState,
} from "./use-preflight-state";

const javaEe = { id: "1", name: "Java EE to Quarkus" };
const spring = { id: "2", name: "Spring Boot to Quarkus" };
const plans: MigrationPlan[] = [
  { ...javaEe, description: "", stages: [] },
  { ...spring, description: "", stages: [] },
];

const path = (
  targetProfileId: number,
  plan = javaEe
): ApplicationMigrationPath => ({
  archetype: { id: 1, name: "Java EE Application" },
  targetProfile: { id: targetProfileId, name: `Profile ${targetProfileId}` },
  plan,
});

const view = (
  overrides: Partial<ApplicationMigrationView> = {}
): ApplicationMigrationView => ({
  configured: true,
  intervention: "none",
  stages: [],
  preflight: "ready",
  plan: javaEe,
  ...overrides,
});

const applications = [
  { id: 1, name: "Customer Management" },
  { id: 2, name: "Branch Operations" },
  { id: 3, name: "Account Ledger" },
];

const migrations: ApplicationMigrationMap = {
  1: view(),
  2: view({ preflight: "blocked", preflightReason: "No repository." }),
  3: view({ plan: spring }),
};

const recommended: PlanChoice = { planSelection: "recommended", planId: "" };
const values = (choice: PlanChoice) => ({
  ...choice,
  targetBranch: " konveyor/migration-1 ",
});

const renderState = (options: Partial<PreflightStateOptions> = {}) =>
  renderHook(
    (props: Partial<PreflightStateOptions>) =>
      usePreflightState({
        applications,
        migrations,
        plans,
        plansStatus: { isLoading: false, isError: false, refetch: jest.fn() },
        choice: recommended,
        ...options,
        ...props,
      }),
    { initialProps: {} }
  );

describe("usePreflightState", () => {
  it("lists the rows by name and runs only the ready ones, one plan run per plan", () => {
    const { result } = renderState();
    const state = result.current;
    expect(state.rows.map(({ application }) => application.name)).toEqual([
      "Account Ledger",
      "Branch Operations",
      "Customer Management",
    ]);
    expect(state.readyCount).toBe(2);
    expect([...state.runIds]).toEqual([3, 1]);
    expect(
      state.startGroups.map((group) => [
        group.plan.name,
        group.applications.map(({ id }) => id),
      ])
    ).toEqual([
      ["Java EE to Quarkus", [1]],
      ["Spring Boot to Quarkus", [3]],
    ]);
    expect(state.startCount).toBe(2);
    expect(state.isRunnable).toBe(true);
    expect(state.toRequest(values(recommended))).toEqual({
      applicationIds: [1, 3],
      planSelection: "recommended",
      planId: undefined,
      targetBranch: "konveyor/migration-1",
    });
  });

  it("waits for a plan before one plan for all can start", () => {
    const { result, rerender } = renderState();
    const single: PlanChoice = { planSelection: "single", planId: "" };
    rerender({ choice: single });
    expect(result.current.isPlanMissing).toBe(true);
    expect(result.current.startGroups).toEqual([]);
    // The Run label still counts the applications that would run.
    expect(result.current.startCount).toBe(2);

    const picked: PlanChoice = { planSelection: "single", planId: "2" };
    rerender({ choice: picked });
    expect(result.current.isPlanMissing).toBe(false);
    expect(result.current.toRequest(values(picked))).toEqual({
      applicationIds: [3, 1],
      planSelection: "single",
      planId: "2",
      targetBranch: "konveyor/migration-1",
    });
  });

  it("names a picked plan from the known plans while the list loads", () => {
    const choice: PlanChoice = { planSelection: "single", planId: "5" };
    const { result } = renderState({
      plans: [],
      choice,
      rerunPlan: { id: "5", name: "Legacy Java to RHEL" },
    });
    expect(result.current.startGroups.map((group) => group.plan)).toEqual([
      { id: "5", name: "Legacy Java to RHEL" },
    ]);
  });

  it("runs the ready rows picked from a fixed plan, all of them at first", () => {
    const choice: PlanChoice = { planSelection: "single", planId: "1" };
    const { result } = renderState({ choice, fixedPlan: javaEe });
    expect(result.current.isSelectable).toBe(true);
    expect([...result.current.runIds]).toEqual([3, 1]);

    act(() => result.current.pickRow(3, false));
    expect([...result.current.runIds]).toEqual([1]);
    expect(result.current.toRequest(values(choice)).applicationIds).toEqual([
      1,
    ]);

    // From the partial state, select all picks every ready row.
    act(() => result.current.pickAllRows(false));
    expect([...result.current.runIds]).toEqual([3, 1]);
    act(() => result.current.pickAllRows(false));
    expect(result.current.runIds.size).toBe(0);
    expect(result.current.startCount).toBe(0);
    expect(result.current.isRunnable).toBe(false);
  });

  it("asks for a target profile pick, then sends it", () => {
    const { result } = renderState({
      applications: [applications[0]],
      migrations: {
        1: view({ plan: undefined, migrationPaths: [path(11), path(12)] }),
      },
    });
    const [row] = result.current.rows;
    expect(result.current.rowChoice(row)?.kind).toBe("required");
    expect(result.current.awaitingProfileCount).toBe(1);
    expect(result.current.hasTargetProfileChoices).toBe(true);
    // Not yet in a plan run, but counted on the Run label.
    expect(result.current.startGroups).toEqual([]);
    expect(result.current.startCount).toBe(1);
    expect(result.current.isRunnable).toBe(false);

    act(() => result.current.pickTargetProfile(1, 12));
    expect(result.current.awaitingProfileCount).toBe(0);
    expect(result.current.isRunnable).toBe(true);
    expect(result.current.toRequest(values(recommended))).toMatchObject({
      applicationIds: [1],
      targetProfiles: [{ application: { id: 1 }, targetProfile: { id: 12 } }],
    });
  });

  it("offers one select per archetype when several rows choose", () => {
    const paths = [path(11), path(12)];
    const { result } = renderState({
      applications: applications.slice(0, 1).concat(applications[2]),
      migrations: {
        1: view({ plan: undefined, migrationPaths: paths }),
        3: view({ plan: undefined, migrationPaths: paths }),
      },
    });
    expect(result.current.archetypePicks).toHaveLength(1);
    act(() =>
      result.current.pickArchetypeTargetProfile(
        result.current.archetypePicks[0],
        11
      )
    );
    expect(result.current.targetProfilePicks).toEqual({ 1: 11, 3: 11 });
    expect(result.current.awaitingProfileCount).toBe(0);
  });

  it("sends a plan run's own exclusions, kept when nothing resolves them", () => {
    withCapabilities({ planSkillResolve: false });
    const { result } = renderState({
      initialExcludedSkills: { "1": ["4"] },
    });
    expect(result.current.skills.excludedCount).toBe(1);
    expect(result.current.skills.hasRerunExclusions).toBe(true);

    act(() =>
      result.current.skills.setIncluded(
        "2",
        { id: "6", name: "Corporate coding standards" },
        false
      )
    );
    expect(result.current.skills.runExclusions).toEqual({
      "1": ["4"],
      "2": ["6"],
    });
    expect(
      result.current.toRequest(values(recommended)).excludedSkills
    ).toEqual([
      { plan: { id: "1" }, skills: [{ id: "4" }] },
      { plan: { id: "2" }, skills: [{ id: "6" }] },
    ]);

    act(() =>
      result.current.skills.setIncluded(
        "1",
        { id: "4", name: "Quarkus best practices" },
        true
      )
    );
    expect(result.current.skills.hasRerunExclusions).toBe(false);
  });

  it("sends no exclusions without skill exclusions", () => {
    withCapabilities({ skillExclusions: false, planSkillResolve: false });
    const { result } = renderState({ initialExcludedSkills: { "1": ["4"] } });
    expect(result.current.skills.excludedCount).toBe(0);
    expect(
      result.current.toRequest(values(recommended)).excludedSkills
    ).toBeUndefined();
  });

  it("blocks a plan whose stage agent has no model", () => {
    const agent = { id: "9", name: "Migrator" };
    const { result } = renderState({
      plans: [
        { ...plans[0], runBlocker: { kind: "noModel", agent } },
        plans[1],
      ],
    });
    expect(result.current.planBlockers).toEqual([
      { plan: javaEe, blocker: { kind: "noModel", agent } },
    ]);
    expect(result.current.isRunnable).toBe(false);

    // Only plans that would run count.
    const { result: other } = renderState({
      applications: [applications[2]],
      plans: [
        { ...plans[0], runBlocker: { kind: "noModel", agent } },
        plans[1],
      ],
    });
    expect(other.current.planBlockers).toEqual([]);
    expect(other.current.isRunnable).toBe(true);
  });

  it("does not count a ready row whose plan cannot run as one that starts", () => {
    const agent = { id: "9", name: "Migrator" };
    const blocked = [
      { ...plans[0], runBlocker: { kind: "noModel" as const, agent } },
      plans[1],
    ];
    const { result } = renderState({ plans: blocked });
    const [ledger, branch, customer] = result.current.rows;
    // Customer Management runs Java EE to Quarkus; Account Ledger runs
    // Spring Boot to Quarkus; Branch Operations is not ready anyway.
    expect(result.current.rowBlocker(customer)).toEqual({
      kind: "noModel",
      agent,
    });
    expect(result.current.rowBlocker(ledger)).toBeUndefined();
    expect(result.current.rowBlocker(branch)).toBeUndefined();
    expect(result.current.readyCount).toBe(2);
    expect(result.current.startableCount).toBe(1);

    // From the blocked plan, every ready row runs it, selected or not.
    const { result: fromPlan } = renderState({
      plans: blocked,
      fixedPlan: javaEe,
    });
    expect(
      fromPlan.current.rows.map((row) => fromPlan.current.rowBlocker(row))
    ).toEqual([
      { kind: "noModel", agent },
      undefined,
      { kind: "noModel", agent },
    ]);
    expect(fromPlan.current.startableCount).toBe(0);
  });
});
