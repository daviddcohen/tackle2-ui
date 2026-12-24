import { SkillsByStage, StageSkill } from "@app/agentic";

import {
  includedSkills,
  isPlanExcludedRow,
  planExcludedSkillIds,
  runExclusionsToSend,
  withRunExclusions,
} from "./run-exclusions";

const agent = { id: "a1", name: "Code Migrator" };
const application = { id: 13, name: "Branch Operations" };
const entry = (
  id: string,
  from: StageSkill["from"][number],
  excluded = false
): StageSkill => ({
  skill: { id, name: `Skill ${id}` },
  loadPolicy: "skill",
  from: [from],
  excluded,
});
const ofAgent = { kind: "agent" as const, agent };
const ofApplication = { kind: "application" as const, application };

/** The plan leaves out 2 and 3; 2 also reaches the application itself. */
const skills: SkillsByStage = {
  stages: [
    {
      order: 1,
      name: "Migrate",
      agent,
      skills: [
        entry("1", ofAgent),
        entry("2", ofAgent, true),
        entry("3", ofAgent, true),
      ],
    },
  ],
  everyStage: [
    {
      application,
      skills: [entry("2", ofApplication), entry("4", ofApplication)],
    },
  ],
};

describe("run exclusions", () => {
  it("cannot include a skill the plan leaves out, but can clear the application's own", () => {
    const isLocked = isPlanExcludedRow(planExcludedSkillIds(skills));
    const [first, second] = skills.stages[0].skills;
    expect(isLocked(first)).toBe(false);
    expect(isLocked(second)).toBe(true);
    expect(isLocked(skills.everyStage[0].skills[0])).toBe(false);
  });

  it("sends only the exclusions of a skill the runs would still get", () => {
    // 3 is the plan's own, "gone" is no longer listed.
    expect(runExclusionsToSend(skills, ["4", "3", "gone", "2"])).toEqual([
      "4",
      "2",
    ]);
    // The skills could not be read: as the user left them.
    expect(runExclusionsToSend(undefined, ["gone"])).toEqual(["gone"]);
  });

  it("counts, for each skill the runs get, the applications that get it", () => {
    const included = (shown: SkillsByStage) =>
      includedSkills(shown, 3).map(({ id, applicationCount }) => [
        id,
        applicationCount,
      ]);
    expect(included(skills)).toEqual([
      ["1", 3],
      ["2", 1],
      ["4", 1],
    ]);
    // A cleared skill is left out wherever it comes from.
    expect(included(withRunExclusions(skills, ["2", "4"]))).toEqual([["1", 3]]);
  });
});
