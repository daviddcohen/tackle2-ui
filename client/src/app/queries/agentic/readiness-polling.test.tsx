import { HttpResponse, http } from "msw/http";

import { DEFAULT_REFETCH_INTERVAL } from "@app/Constants";
import {
  Agent,
  MigrationPlan,
  ModelProjection,
  Skill,
  SkillCollection,
} from "@app/agentic";
import type { AgentResource } from "@app/api/agentic/contract";
import { AgenticFixtures, stubAgentic } from "@app/test-config/agentic-stubs";
import { act, renderHook, waitFor } from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import { useFetchAgentTestRuns } from "./agent-test-runs";
import { useFetchAgentById, useFetchAgents } from "./agents";
import { useFetchModels } from "./models";
import { useFetchMigrationPlans } from "./plans";
import { useFetchSkillCollectionById } from "./skill-collections";
import { useFetchSkills } from "./skills";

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

const model: ModelProjection = {
  id: "model",
  name: "Model",
  provider: { id: "openai", name: "OpenAI" },
  isRuntimeProvider: true,
  model: "gpt-4o",
  contextWindow: 128000,
  endpoint: "https://api.openai.com",
  verificationStatus: "pending",
  isOrganizationDefault: false,
};
const notReady = { ready: false, message: 'Gateway "model" is not Ready' };
const ready = { ready: true };

const useIsModelVerified = () => {
  const [read] = useFetchModels().models;
  return read && read.verificationStatus === "verified";
};

/** The fixtures before and after the object is ready, and what a page reads. */
const cases: [
  string,
  (isReady: () => boolean) => AgenticFixtures,
  () => boolean | undefined,
][] = [
  [
    "an agent",
    (isReady) => ({
      agents: () => [{ ...agent, readiness: isReady() ? ready : notReady }],
    }),
    () => useFetchAgentById("agent").agent?.readiness?.ready,
  ],
  [
    "the agents",
    (isReady) => ({
      agents: () => [{ ...agent, readiness: isReady() ? ready : notReady }],
    }),
    () => useFetchAgents().agents[0]?.readiness?.ready,
  ],
  [
    "the plans",
    (isReady) => ({
      agents: [],
      plans: () => [{ ...plan, readiness: isReady() ? ready : notReady }],
    }),
    () => useFetchMigrationPlans().migrationPlans[0]?.readiness?.ready,
  ],
  [
    "the skills",
    (isReady) => ({
      skills: () => [{ ...skill, readiness: isReady() ? ready : notReady }],
    }),
    () => useFetchSkills().skills[0]?.readiness?.ready,
  ],
  [
    "a model being verified",
    (isReady) => ({
      models: () => [
        { ...model, verificationStatus: isReady() ? "verified" : "pending" },
      ],
    }),
    useIsModelVerified,
  ],
  [
    "an unreachable model",
    (isReady) => ({
      models: () => [
        {
          ...model,
          verificationStatus: isReady() ? "verified" : "unreachable",
        },
      ],
    }),
    useIsModelVerified,
  ],
  [
    "a collection whose image is being read",
    (isReady) => ({
      skillCollections: () => [
        isReady()
          ? { ...collection, readiness: ready }
          : { ...collection, isEnumerating: true },
      ],
    }),
    () => {
      const read = useFetchSkillCollectionById("collection").skillCollection;
      return read?.isEnumerating ? false : read?.readiness?.ready;
    },
  ],
  [
    "a test run that has not ended",
    (isReady) => ({
      agentTestRuns: () => [
        {
          id: "run",
          agent: { id: "agent", name: "Agent" },
          task: "",
          phase: isReady() ? "Succeeded" : "Running",
        },
      ],
    }),
    () => {
      const [read] = useFetchAgentTestRuns("agent").agentTestRuns;
      return read && read.phase === "Succeeded";
    },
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
    "reads %s again until it is ready, then no more",
    async (_name, fixtures, useReady) => {
      let isReady = false;
      let reads = 0;
      stubAgentic(
        server,
        fixtures(() => {
          reads += 1;
          return isReady;
        })
      );
      const { result } = renderHook(useReady);
      await waitFor(() => expect(result.current).toBe(false));

      isReady = true;
      await advance(DEFAULT_REFETCH_INTERVAL + 1000);
      await waitFor(() => expect(result.current).toBe(true));

      const readsWhenReady = reads;
      await advance(5 * DEFAULT_REFETCH_INTERVAL);
      expect(reads).toBe(readsWhenReady);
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
      http.get("*/hub/agentic/agents/agent", () => {
        reads += 1;
        return HttpResponse.json(edited(reads > 1));
      })
    );
    const { result } = renderHook(() => useFetchAgentById("agent").agent);
    await waitFor(() => expect(result.current).toBeDefined());
    expect(result.current?.readiness).toBeUndefined();

    await advance(DEFAULT_REFETCH_INTERVAL + 1000);
    await waitFor(() =>
      expect(result.current?.readiness).toEqual({
        ready: false,
        message: 'Gateway "missing" not found',
      })
    );
  });
});
