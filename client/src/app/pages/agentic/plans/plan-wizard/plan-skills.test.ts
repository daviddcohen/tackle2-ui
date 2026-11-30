import { SkillsByStage, StageSkill } from "@app/agentic";

import {
  draftSkills,
  draftSkillsByStage,
  excludedDraftSkills,
  excludedSummaryGroups,
} from "./plan-skills";

const coder = { id: "2", name: "Code Migrator" };
const app = { id: 7, name: "Inventory" };

const entry = (
  id: string,
  name: string,
  from: StageSkill["from"] = [{ kind: "agent", agent: coder }]
): StageSkill => ({
  skill: { id, name },
  loadPolicy: "skill",
  from,
  excluded: false,
});

const skills = {
  stages: [
    {
      order: 1,
      name: "",
      agent: coder,
      skills: [entry("9", "EJB"), entry("1", "Jakarta")],
    },
  ],
  everyStage: [
    {
      skills: [
        entry("9", "EJB", [{ kind: "application", application: app }]),
        entry("3", "Quarkus"),
      ],
    },
  ],
} as unknown as SkillsByStage;

const names = (refs: { name: string }[]) => refs.map(({ name }) => name);

describe("draftSkillsByStage", () => {
  it("names and numbers the groups after the form's stages", () => {
    const draft = draftSkillsByStage(
      skills,
      [{ order: 3, name: "Migrate" }],
      []
    );
    expect(draft.stages[0]).toMatchObject({ order: 3, name: "Migrate" });
  });

  it("marks excluded rows, except a skill attached to the application", () => {
    const draft = draftSkillsByStage(skills, [], ["9"]);
    expect(draft.stages[0].skills.map((row) => row.excluded)).toEqual([
      true,
      false,
    ]);
    expect(draft.everyStage[0].skills.map((row) => row.excluded)).toEqual([
      false,
      false,
    ]);
  });
});

describe("draftSkills", () => {
  it("lists every skill once, in name order", () => {
    expect(names(draftSkills(skills))).toEqual(["EJB", "Jakarta", "Quarkus"]);
    expect(names(excludedDraftSkills(skills, ["3", "77"]))).toEqual([
      "Quarkus",
    ]);
  });
});

describe("excludedSummaryGroups", () => {
  it("has one plain group for a new plan, or none", () => {
    expect(excludedSummaryGroups(skills, [], undefined)).toEqual({
      groups: [],
      isPlain: true,
    });
    const summary = excludedSummaryGroups(skills, ["3", "1"], undefined);
    expect(summary.isPlain).toBe(true);
    expect(names(summary.groups[0].skills)).toEqual(["Jakarta", "Quarkus"]);
  });

  it("groups an edit's exclusions by what the save changes", () => {
    const summary = excludedSummaryGroups(
      skills,
      ["1", "9"],
      [
        { id: "9", name: "EJB" },
        { id: "77", name: "Retired" },
        { id: "3", name: "Quarkus" },
      ]
    );
    expect(summary.isPlain).toBe(false);
    expect(
      summary.groups.map(({ key, skills: refs }) => [key, names(refs)])
    ).toEqual([
      ["agentic.plan.skillsNewlyExcluded", ["Jakarta"]],
      ["agentic.plan.skillsNoLongerExcluded", ["Quarkus", "Retired"]],
      ["agentic.plan.skillsStillExcluded", ["EJB"]],
    ]);
  });

  it("is plain for a lone newly or still excluded group, never for no longer excluded", () => {
    expect(
      excludedSummaryGroups(skills, ["9"], [{ id: "9", name: "EJB" }]).isPlain
    ).toBe(true);
    const dropped = excludedSummaryGroups(
      skills,
      [],
      [{ id: "9", name: "EJB" }]
    );
    expect(dropped.groups.map(({ key }) => key)).toEqual([
      "agentic.plan.skillsNoLongerExcluded",
    ]);
    expect(dropped.isPlain).toBe(false);
  });
});
