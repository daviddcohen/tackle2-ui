import { MigrationPlan } from "@app/agentic";

import {
  NOT_ASSIGNED,
  archetypeFilterOptions,
  matchesArchetypeFilter,
  planNameValue,
} from "./plan-filters";

const javaEe = { id: 1, name: "Java EE Application" };
const legacy = { id: 3, name: "Legacy Java Application" };

const plan = (
  id: string,
  migrationPaths: MigrationPlan["migrationPaths"]
): MigrationPlan => ({
  id,
  name: `Plan ${id}`,
  description: "",
  stages: [],
  migrationPaths,
});

const onJavaEe = plan("1", [
  { archetype: javaEe, targetProfile: { id: 11, name: "Quarkus 3.x" } },
  { archetype: javaEe, targetProfile: { id: 12, name: "Open Liberty" } },
]);
const onLegacy = plan("2", [
  { archetype: legacy, targetProfile: { id: 31, name: "Java 8 on OpenShift" } },
]);
const notAssigned = plan("3", []);
const unknown = plan("4", undefined);

describe("archetypeFilterOptions", () => {
  it("lists each archetype once, by name, then Not assigned", () => {
    expect(
      archetypeFilterOptions(
        [onLegacy, unknown, onJavaEe, notAssigned],
        "Not assigned"
      )
    ).toEqual([
      { value: "1", label: "Java EE Application" },
      { value: "3", label: "Legacy Java Application" },
      { value: NOT_ASSIGNED, label: "Not assigned" },
    ]);
  });

  it("offers only Not assigned when no plan reports a target profile", () => {
    expect(archetypeFilterOptions([unknown], "Not assigned")).toEqual([
      { value: NOT_ASSIGNED, label: "Not assigned" },
    ]);
  });
});

describe("matchesArchetypeFilter", () => {
  it("matches the plans a target profile of the archetype uses", () => {
    expect(matchesArchetypeFilter("1", onJavaEe)).toBe(true);
    expect(matchesArchetypeFilter("1", onLegacy)).toBe(false);
    expect(matchesArchetypeFilter("1", notAssigned)).toBe(false);
  });

  it("matches Not assigned only for plans no target profile uses", () => {
    expect(matchesArchetypeFilter(NOT_ASSIGNED, notAssigned)).toBe(true);
    expect(matchesArchetypeFilter(NOT_ASSIGNED, onJavaEe)).toBe(false);
  });

  it("never matches a plan whose target profiles are not reported", () => {
    expect(matchesArchetypeFilter("1", unknown)).toBe(false);
    expect(matchesArchetypeFilter(NOT_ASSIGNED, unknown)).toBe(false);
  });
});

describe("planNameValue", () => {
  it("is the plan name", () => {
    expect(planNameValue(onJavaEe)).toBe("Plan 1");
  });
});
