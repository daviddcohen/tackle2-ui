import { rest } from "msw";

import { Agent, MigrationPlan, Skill, SkillCollection } from "@app/agentic";
import type { AgentResource } from "@app/api/agentic/contract";
import { AgenticFixtures, stubAgentic } from "@app/test-config/agentic-stubs";
import { act, renderHook, waitFor } from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import { useFetchAgentById, useFetchAgents } from "./agents";
import { useFetchMigrationPlanById, useFetchMigrationPlans } from "./plans";
import { POLL_FAST_MS } from "./policy";
import {
  useFetchSkillCollectionById,
  useFetchSkillCollections,
} from "./skill-collections";
import { useFetchSkillById, useFetchSkills } from "./skills";

const agent: Agent = {
  id: "agent",
  name: "Agent",
  description: "",
  model: { id: "model", name: "Model" },
  skills: [],
  prompt: "",
  capabilities: [],
  parameters: [],
};
const plan: MigrationPlan = {
  id: "plan",
  name: "Plan",
  description: "",
  stages: [],
};
const skill: Skill = {
  id: "skill",
  name: "Skill",
  description: "",
  sourceType: "inline",
};
const collection: SkillCollection = {
  id: "collection",
  name: "Collection",
  description: "",
  skills: [],
  image: "quay.io/konveyor/skills:1",
};

/** What the Hub reports now, and how often it was read. */
interface Hub {
  ready: boolean;
  reads: number;
}

const readiness = (hub: Hub) =>
  hub.ready
    ? { ready: true }
    : { ready: false, message: 'Gateway "model" is not Ready' };

const cases: [
  string,
  (hub: Hub) => AgenticFixtures,
  () => boolean | undefined,
][] = [
  [
    "an agent",
    (hub) => ({
      agents: () => {
        hub.reads += 1;
        return [{ ...agent, readiness: readiness(hub) }];
      },
    }),
    () => useFetchAgentById("agent").agent?.readiness?.ready,
  ],
  [
    "the agents",
    (hub) => ({
      agents: () => {
        hub.reads += 1;
        return [{ ...agent, readiness: readiness(hub) }];
      },
    }),
    () => useFetchAgents().agents[0]?.readiness?.ready,
  ],
  [
    "a plan",
    (hub) => ({
      agents: [],
      plans: () => {
        hub.reads += 1;
        return [{ ...plan, readiness: readiness(hub) }];
      },
    }),
    () => useFetchMigrationPlanById("plan").migrationPlan?.readiness?.ready,
  ],
  [
    "the plans, as the Run migration plan dialog reads them",
    (hub) => ({
      agents: [],
      plans: () => {
        hub.reads += 1;
        return [{ ...plan, readiness: readiness(hub) }];
      },
    }),
    () => useFetchMigrationPlans().migrationPlans[0]?.readiness?.ready,
  ],
  [
    "a skill",
    (hub) => ({
      skills: () => {
        hub.reads += 1;
        return [{ ...skill, readiness: readiness(hub) }];
      },
    }),
    () => useFetchSkillById("skill").skill?.readiness?.ready,
  ],
  [
    "the skills",
    (hub) => ({
      skills: () => {
        hub.reads += 1;
        return [{ ...skill, readiness: readiness(hub) }];
      },
    }),
    () => useFetchSkills().skills[0]?.readiness?.ready,
  ],
  [
    "a collection whose image is being read",
    (hub) => ({
      skillCollections: () => {
        hub.reads += 1;
        return [
          hub.ready
            ? { ...collection, readiness: { ready: true } }
            : { ...collection, isEnumerating: true },
        ];
      },
    }),
    () => {
      const read = useFetchSkillCollectionById("collection").skillCollection;
      return read?.isEnumerating ? false : read?.readiness?.ready;
    },
  ],
  [
    "the collections",
    (hub) => ({
      skillCollections: () => {
        hub.reads += 1;
        return [{ ...collection, readiness: readiness(hub) }];
      },
    }),
    () => useFetchSkillCollections().skillCollections[0]?.readiness?.ready,
  ],
];

describe("readiness polling", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  const advance = async (ms: number) => {
    for (let elapsed = 0; elapsed < ms; elapsed += 1000) {
      await act(async () => {
        await jest.advanceTimersByTimeAsync(1000);
      });
    }
  };

  it.each(cases)(
    "reads %s again while not Ready, and stops once the Hub reports it Ready",
    async (_name, fixtures, useReady) => {
      const hub: Hub = { ready: false, reads: 0 };
      stubAgentic(server, fixtures(hub));
      const { result } = renderHook(useReady);
      await waitFor(() => expect(result.current).toBe(false));

      // Turned Ready by the controller: shown without a reload or a focus.
      hub.ready = true;
      await advance(POLL_FAST_MS + 1000);
      await waitFor(() => expect(result.current).toBe(true));

      const readsWhenReady = hub.reads;
      await advance(5 * POLL_FAST_MS);
      expect(hub.reads).toBe(readsWhenReady);
    }
  );

  it("reads an agent again after an edit until the controller reports on it", async () => {
    // The read after the save beats the controller: its Ready condition
    // still describes generation 1, so it says nothing yet. The controller
    // then finds the new Model missing.
    let reads = 0;
    const edited = (observed: boolean): AgentResource => ({
      metadata: { name: "agent", uid: "a1", generation: 2 },
      spec: { image: "quay.io/konveyor/agent-java:latest", gateways: [] },
      status: {
        conditions: [
          observed
            ? {
                type: "Ready",
                status: "False",
                reason: "DependenciesNotReady",
                message: 'Gateway "missing" not found',
                observedGeneration: 2,
              }
            : {
                type: "Ready",
                status: "True",
                reason: "Ready",
                message: "",
                observedGeneration: 1,
              },
        ],
      },
    });
    stubAgentic(server, { agents: [], skills: [], skillCollections: [] });
    server.use(
      rest.get("*/hub/agentic/agents/agent", (_req, res, ctx) => {
        reads += 1;
        return res(ctx.json(edited(reads > 1)));
      })
    );
    const { result } = renderHook(() => useFetchAgentById("agent").agent);
    await waitFor(() => expect(result.current).toBeDefined());
    expect(result.current?.readiness).toBeUndefined();

    await advance(POLL_FAST_MS + 1000);
    await waitFor(() =>
      expect(result.current?.readiness).toEqual({
        ready: false,
        message: 'Gateway "missing" not found',
      })
    );
  });
});
