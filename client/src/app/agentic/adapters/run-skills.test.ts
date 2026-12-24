import type { ProposedWorkflowRun } from "@app/api/agentic/proposed";

import type { StageAgentRun } from "../observability";
import type { PlanSkillSources } from "../plan-skills";
import type { StageRun } from "../types";

import { toRunSkills } from "./index";

const application = { id: 1, name: "Inventory" };
const agent = { id: "migrator", name: "Migrator" };

const stage = (status: StageRun["status"]): StageRun => ({
  stageId: "migrate",
  name: "Migrate",
  agent,
  instructions: "",
  requiresApproval: false,
  order: 1,
  status,
});

const sources: PlanSkillSources = {
  agents: [{ ...agent, skillIds: ["jakarta", "ejb"], collectionIds: [] }],
  collections: [],
  skills: [
    { id: "jakarta", name: "Jakarta EE" },
    { id: "ejb", name: "EJB" },
    { id: "house", name: "House rules", loadPolicy: "rule" },
  ],
};

/** The skills of a run with one stage, whose AgentRun reports `reported`. */
const skillsOf = (
  status: StageRun["status"],
  reported?: StageAgentRun["skills"],
  spec: Partial<ProposedWorkflowRun["spec"]> = {}
) =>
  toRunSkills(
    {
      metadata: { name: "r-1" },
      spec: { workflowRef: "to-quarkus", skillCards: [], ...spec },
    },
    { application, stageRuns: [stage(status)] },
    [
      {
        name: "r-1-migrate",
        runId: "r-1",
        stageId: "migrate",
        phase: "Running",
        containers: [],
        skills: reported,
      },
    ],
    sources
  );

describe("toRunSkills", () => {
  it("lists what a started stage reports", () => {
    const skills = skillsOf("Running", [
      { name: "jakarta", type: "rule", from: [{ kind: "agent" }] },
      {
        name: "deleted-since",
        type: "skill",
        from: [{ kind: "agent" }],
        excluded: true,
      },
    ]);
    expect(skills?.stages[0].skills).toEqual([
      {
        skill: { id: "jakarta", name: "Jakarta EE" },
        loadPolicy: "rule",
        from: [{ kind: "agent", agent }],
        excluded: false,
      },
      {
        skill: { id: "deleted-since", name: "deleted-since" },
        loadPolicy: "skill",
        from: [{ kind: "agent", agent }],
        excluded: true,
      },
    ]);
  });

  it("lists what every stage gets from the run", () => {
    const from = [{ kind: "application" as const, application }];
    const skills = skillsOf("Running", [], {
      skillCards: [{ ref: "house", from }],
    });
    expect(skills?.everyStage).toEqual([
      {
        application,
        skills: [
          {
            skill: { id: "house", name: "House rules" },
            loadPolicy: "rule",
            from,
            excluded: false,
          },
        ],
      },
    ]);
  });

  it("composes a stage that has not started from its agent and the exclusions", () => {
    const skills = skillsOf("Pending", undefined, {
      skills: { exclude: [{ ref: "ejb" }] },
    });
    expect(
      skills?.stages[0].skills.map(({ skill, excluded }) => [
        skill.name,
        excluded,
      ])
    ).toEqual([
      ["Jakarta EE", false],
      ["EJB", true],
    ]);
  });

  it("tells unknown skills from none, which Go writes as null", () => {
    const unknown = skillsOf("Running")?.stages[0];
    expect(unknown).toMatchObject({ skills: [], isUnknown: true });
    const none = skillsOf("Running", null as never)?.stages[0];
    expect(none?.skills).toEqual([]);
    expect(none?.isUnknown).toBeUndefined();
  });
});
