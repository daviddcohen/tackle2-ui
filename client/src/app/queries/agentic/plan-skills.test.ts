import { Agent, MigrationPlan, Skill } from "@app/agentic";
import {
  recordProposedRequests,
  stubAgentic,
} from "@app/test-config/agentic-stubs";
import { withCapabilities } from "@app/test-config/capabilities";
import { renderHook, waitFor } from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import { useFetchSkillPlans, useResolvePlanSkills } from ".";

const migrator = { id: "migrator", name: "Code Migrator" };
const java = { id: "java", name: "Java" };
const quarkus = { id: "quarkus", name: "Spring Boot to Quarkus" };
const jpa = { id: "jpa", name: "JPA mappings" };
const fromAgent = { kind: "agent", agent: migrator };
const fromJava = { kind: "collection", agent: migrator, collection: java };

const skill = (fields: Partial<Skill>) =>
  ({ description: "", sourceType: "inline", ...fields }) as Skill;

const stage = (order: number, name: string, agentId: string) => ({
  id: `stage-${order}`,
  name,
  agent: { id: agentId, name: "" },
  instructions: "",
  requiresApproval: false,
  order,
});

describe("Plan skills on a Hub that does not resolve them", () => {
  let proposed: ReturnType<typeof recordProposedRequests>;

  beforeEach(() => {
    withCapabilities({ planSkillResolve: false, skillPlans: false });
    stubAgentic(server, {
      // The collection also has a skill that the Hub no longer lists.
      agents: [
        { ...migrator, skills: [quarkus], skillCollections: [java] } as Agent,
      ],
      skillCollections: [
        {
          ...java,
          description: "",
          skills: [quarkus, jpa, { id: "gone", name: "gone" }],
        },
      ],
      skills: [skill(quarkus), skill({ ...jpa, loadPolicy: "rule" })],
      plans: [
        {
          id: "to-quarkus",
          name: "To Quarkus",
          description: "",
          stages: [
            stage(2, "Migrate", "migrator"),
            stage(1, "Assess", "deleted-agent"),
          ],
        } as MigrationPlan,
      ],
    });
    proposed = recordProposedRequests(server);
  });
  afterEach(() => {
    proposed.stop();
    expect(proposed.sent).toEqual([]);
  });

  it("gives a stage its agent's skills, then those of the agent's collections, each once", async () => {
    const { result } = renderHook(() =>
      useResolvePlanSkills({
        stages: [
          { agent: { id: "deleted-agent" }, name: "Assess" },
          { agent: { id: "migrator" }, name: "Migrate" },
        ],
      })
    );
    await waitFor(() =>
      expect(result.current.skillsByStage?.stages).toEqual([
        {
          order: 1,
          name: "Assess",
          agent: { id: "deleted-agent", name: "deleted-agent" },
          skills: [],
        },
        {
          order: 2,
          name: "Migrate",
          agent: migrator,
          skills: [
            {
              skill: quarkus,
              loadPolicy: "skill",
              from: [fromAgent, fromJava],
              excluded: false,
            },
            {
              skill: jpa,
              loadPolicy: "rule",
              from: [fromJava],
              excluded: false,
            },
          ],
        },
      ])
    );
  });

  it("lists the plans that give a skill to a stage", async () => {
    const { result } = renderHook(() => useFetchSkillPlans("jpa"));
    await waitFor(() =>
      expect(result.current.skillPlans).toEqual([
        {
          plan: { id: "to-quarkus", name: "To Quarkus" },
          placements: [
            {
              stage: { order: 2, name: "Migrate" },
              from: [fromJava],
              excluded: false,
            },
          ],
        },
      ])
    );
  });
});
