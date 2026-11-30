import { TFunction } from "i18next";

import { SkillsByStage, StageSkill } from "@app/agentic";
import { englishT } from "@app/test-config/english-i18n";

import {
  isAttachedToApplication,
  skillStagesText,
  skillsEmptyState,
  toSkillGroups,
} from "./stage-skills-groups";

const t = englishT as unknown as TFunction;

const coder = { id: "7", name: "Java Code Migrator" };
const proposer = { id: "1", name: "Migration Proposal Agent" };

const entry = (id: string, from: StageSkill["from"]): StageSkill => ({
  skill: { id, name: `Skill ${id}` },
  loadPolicy: "skill",
  from,
  excluded: false,
});

const fromAgent = (id: string) => entry(id, [{ kind: "agent", agent: coder }]);

/** Two stages given out of order, an application's and a plan's Every stage. */
const skills: SkillsByStage = {
  stages: [
    {
      order: 3,
      name: "Migrate",
      agent: coder,
      stageId: "s3",
      skills: [fromAgent("a"), fromAgent("b")],
    },
    {
      order: 1,
      name: "Prepare",
      agent: proposer,
      stageId: "s1",
      skills: [fromAgent("b")],
    },
  ],
  everyStage: [
    {
      application: { id: 4, name: "Claims Processing" },
      skills: [fromAgent("c")],
    },
    { skills: [] },
  ],
};

const keys = (groups: ReturnType<typeof toSkillGroups>) =>
  groups.map((group) => group.key);

describe("toSkillGroups", () => {
  it("puts the stages in order, then the Every stage groups as given", () => {
    const groups = toSkillGroups(skills);
    expect(keys(groups)).toEqual([
      "stage-1",
      "stage-3",
      "every-stage-4",
      "every-stage-plan-1",
    ]);
    expect(groups.map((group) => group.kind)).toEqual([
      "stage",
      "stage",
      "everyStage",
      "everyStage",
    ]);
    expect(groups[0].group).toBe(skills.stages[1]);
  });

  it("keeps only the filtered stage and application", () => {
    expect(keys(toSkillGroups(skills, { stageId: "s3" }))).toEqual([
      "stage-3",
      "every-stage-4",
      "every-stage-plan-1",
    ]);
    expect(keys(toSkillGroups(skills, { applicationId: 4 }))).toEqual([
      "stage-1",
      "stage-3",
      "every-stage-4",
    ]);
    expect(
      keys(toSkillGroups(skills, { stageId: "s1", applicationId: 9 }))
    ).toEqual(["stage-1"]);
  });

  it("does not filter on an empty filter", () => {
    expect(keys(toSkillGroups(skills, {}))).toEqual(
      keys(toSkillGroups(skills))
    );
  });
});

describe("skillsEmptyState", () => {
  const state = (
    data: SkillsByStage,
    filter?: Parameters<typeof toSkillGroups>[1]
  ) => skillsEmptyState(data, toSkillGroups(data, filter), filter);

  it("is undefined when there are groups to show", () => {
    expect(state(skills)).toBeUndefined();
    expect(state(skills, { stageId: "s1" })).toBeUndefined();
  });

  it("asks for a stage for a draft with no stages but an Every stage group", () => {
    const draft = { stages: [], everyStage: [{ skills: [] }] };
    expect(toSkillGroups(draft)).toHaveLength(1);
    expect(state(draft)).toBe("noStages");
    expect(state(draft, { applicationId: 4 })).toBe("noStages");
  });

  it("asks for a stage when there are no groups and no filter", () => {
    expect(state({ stages: [], everyStage: [] })).toBe("noStages");
  });

  it("says no skills when the filter matches no group", () => {
    expect(state(skills, { stageId: "s9", applicationId: 9 })).toBe("noSkills");
    // A stage filter on a plan without stages: nothing covers that stage.
    expect(state({ stages: [], everyStage: [] }, { stageId: "s1" })).toBe(
      "noSkills"
    );
  });
});

describe("isAttachedToApplication", () => {
  it("is true only for a skill attached to the application itself", () => {
    expect(
      isAttachedToApplication(
        entry("x", [
          { kind: "agent", agent: coder },
          { kind: "application", application: { id: 4, name: "Claims" } },
        ])
      )
    ).toBe(true);
    expect(isAttachedToApplication(fromAgent("x"))).toBe(false);
  });
});

describe("skillStagesText", () => {
  it("says every stage when an Every stage group has the skill", () => {
    expect(skillStagesText(t, skills, "c")).toBe("every stage");
  });

  it("names one stage", () => {
    expect(skillStagesText(t, skills, "a")).toBe("stage 3");
  });

  it("names several stages in order", () => {
    expect(skillStagesText(t, skills, "b")).toBe("stages 1 and 3");
  });

  it("is undefined when no group has the skill", () => {
    expect(skillStagesText(t, skills, "missing")).toBeUndefined();
  });
});
