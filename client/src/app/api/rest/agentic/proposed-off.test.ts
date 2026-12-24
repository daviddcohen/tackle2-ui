/**
 * What the REST layer writes to a Hub that serves no proposed field. The Hub
 * decodes `spec` strictly, so one such field makes it refuse the whole save.
 * Every request here carries all the proposed values its form can give: with
 * the capabilities on they are sent, with them off none may be.
 */
import type * as Crd from "@app/api/agentic/contract";
import { withoutCapabilities } from "@app/test-config/capabilities";
import {
  AGENT_KIND,
  GATEWAY_KIND,
  SKILL_CARD_KIND,
  SKILL_COLLECTION_KIND,
} from "@mocks/stub-new-work/agentic/crd/config-codec";
import {
  AGENT_RUN_KIND,
  WORKFLOW_KIND,
  WORKFLOW_RUN_KIND,
} from "@mocks/stub-new-work/agentic/crd/execution-codec";
import type { HubResourceKind } from "@mocks/stub-new-work/agentic/crd/hub-resource";

import {
  controllerObject,
  serveHub,
  writesOf,
} from "./__fixtures__/hub-server";
import { startAgentTestRun } from "./agent-test-runs";
import { createAgent, updateAgent } from "./agents";
import { startPlanRuns } from "./application-migrations";
import { updateModel } from "./models";
import { createMigrationPlan, updateMigrationPlan } from "./plans";
import { changeSkillAttachments } from "./skill-attachments";
import {
  createSkillCollection,
  updateSkillCollection,
  updateSkillCollectionAgents,
} from "./skill-collections";
import { createSkill, updateSkill } from "./skills";

const HUB = "/hub/agentic";

/**
 * The fields of the objects inside a spec, which the mock's tables leave out:
 * by field name, for every kind alike.
 */
const NESTED_FIELDS: Record<string, string[]> = {
  credentialRef: ["secretName", "key"],
  env: ["name", "value", "valueFrom"],
  execution: ["mode", "maxTurns", "maxCost", "askUser"],
  gateways: ["ref"],
  gitConfig: ["userName", "userEmail"],
  model: ["name", "contextWindow", "tier"],
  params: ["name", "type", "description", "default", "required"],
  skillCards: ["ref"],
  skillCollections: ["ref"],
  skills: ["name", "skillCardRef", "image", "source", "ref", "subPath", "type"],
};

/** The fields of `value` that are not `served`, and those of what it holds. */
const notServed = (
  value: object,
  served: readonly string[],
  kind: HubResourceKind
): string[] =>
  Object.entries(value).flatMap(([field, held]) => {
    if (!served.includes(field)) return [field];
    const fields =
      kind.specItemFields?.[field]?.fields ?? NESTED_FIELDS[field] ?? [];
    return [held]
      .flat()
      .filter((item) => typeof item === "object" && item !== null)
      .flatMap((item: object) => notServed(item, fields, kind))
      .map((inner) => `${field}.${inner}`);
  });

type Body = { metadata: Crd.ObjectMeta; spec: object };

/** Sends `write` to a Hub: what it wrote, and what of it is not served. */
const send = async (kind: HubResourceKind, write: () => Promise<unknown>) => {
  const requests = serveHub(routes);
  await write();
  const writes = requests.filter(({ method }) => method !== "GET");
  return {
    writes: writesOf(requests),
    notServed: writes.flatMap(({ body }) => {
      const { metadata, spec } = body as Body;
      return [
        ...notServed(spec, kind.specFields, kind),
        ...Object.keys(metadata.labels ?? {}).filter((label) =>
          kind.proposedUpdateLabels?.includes(label)
        ),
      ].sort();
    }),
  };
};

const routes = {
  // A start asks first whether its application is still there.
  "GET /hub/applications/1": { id: 1, name: "Claims" },
  [`GET ${HUB}/agents`]: [controllerObject("Agent", "migration-agent")],
  [`GET ${HUB}/agents/migration-agent`]: {
    metadata: { name: "migration-agent" },
    spec: {
      ...controllerObject("Agent", "migration-agent").spec,
      params: [{ name: "target", type: "string", required: true }],
      gitConfig: { userName: "Agent", userEmail: "agent@example.com" },
      execution: { maxTurns: 40, maxCost: "5" },
    } satisfies Crd.AgentResourceSpec,
  },
  [`GET ${HUB}/gateways/anthropic`]: controllerObject("Gateway", "anthropic"),
  [`GET ${HUB}/skills/house-rules`]: controllerObject(
    "SkillCard",
    "house-rules"
  ),
  [`GET ${HUB}/skillcollections/java`]: {
    metadata: { name: "java" },
    spec: { skills: [{ name: "plan", skillCardRef: "plan" }] },
  },
  [`GET ${HUB}/workflows/to-quarkus`]: {
    metadata: { name: "to-quarkus" },
    spec: {
      guide: "One application per run.",
      stages: [
        {
          name: "migrate",
          agentRef: "migration-agent",
          execution: { mode: "approve", maxTurns: 40 },
        },
      ],
    },
  },
};

// A name cannot change while names are not served, so each update keeps it.
const skill = {
  name: "house-rules",
  description: "Our rules",
  sourceType: "git" as const,
  repoUrl: "https://git.example.com/skills",
  repoBranch: "main",
  repoPath: "rules",
  loadPolicy: "rule" as const,
};
const collection = {
  name: "java",
  description: "For Java",
  skills: [{ id: "house-rules" }],
};
const agent = {
  name: "migration-agent",
  description: "Migrates",
  model: { id: "anthropic" },
  skills: [{ id: "house-rules" }],
  skillCollections: [{ id: "java" }],
  prompt: "Migrate.",
  capabilities: ["Java"],
  parameters: [{ name: "target", type: "string" as const, description: "To" }],
};
const plan = {
  name: "to-quarkus",
  description: "To Quarkus 3",
  stages: [
    {
      id: "migrate",
      name: "Migrate",
      agent: { id: "migration-agent" },
      instructions: "Migrate.",
      requiresApproval: true,
    },
  ],
  excludedSkills: [{ id: "house-rules" }],
};

const DESCRIBED = ["description", "displayName"];
const PLAN_FIELDS = [...DESCRIBED, "stages.displayName", "stages.skills"];

/**
 * A write, the kind whose fields its body is read against, what the Hub gets,
 * and the proposed fields in it while they are on.
 */
type Case = [string, HubResourceKind, () => Promise<unknown>, string, string[]];

describe("Writes with every capability off", () => {
  it.each<Case>([
    [
      "a new skill",
      SKILL_CARD_KIND,
      () => createSkill(skill),
      `POST ${HUB}/skills`,
      [],
    ],
    [
      "a saved skill",
      SKILL_CARD_KIND,
      () => updateSkill({ id: "house-rules", ...skill }),
      `PUT ${HUB}/skills/house-rules`,
      [],
    ],
    [
      "a skill attached to an agent",
      AGENT_KIND,
      () =>
        changeSkillAttachments({
          skillId: "house-rules",
          attach: [{ type: "agent", id: "migration-agent", name: "Agent" }],
        }),
      `PUT ${HUB}/agents/migration-agent`,
      [],
    ],
    [
      "a skill attached to a skill collection",
      SKILL_COLLECTION_KIND,
      () =>
        changeSkillAttachments({
          skillId: "house-rules",
          attach: [{ type: "skillCollection", id: "java", name: "Java" }],
        }),
      `PUT ${HUB}/skillcollections/java`,
      [],
    ],
    [
      "a new skill collection",
      SKILL_COLLECTION_KIND,
      () => createSkillCollection(collection),
      `POST ${HUB}/skillcollections`,
      DESCRIBED,
    ],
    [
      "a saved skill collection",
      SKILL_COLLECTION_KIND,
      () =>
        updateSkillCollection({
          id: "java",
          ...collection,
          skills: { add: collection.skills, remove: [] },
        }),
      `PUT ${HUB}/skillcollections/java`,
      DESCRIBED,
    ],
    [
      "a skill collection added to an agent",
      AGENT_KIND,
      () =>
        updateSkillCollectionAgents({
          collectionId: "java",
          add: [{ id: "migration-agent" }],
        }),
      `PUT ${HUB}/agents/migration-agent`,
      [],
    ],
    [
      "a saved model",
      GATEWAY_KIND,
      () =>
        updateModel({
          id: "anthropic",
          name: "anthropic",
          description: "Ours",
          provider: {
            id: "anthropic-production",
            providerType: "anthropic",
            endpoint: "https://api.anthropic.com",
          },
          model: "claude-haiku-4-5",
        }),
      `PUT ${HUB}/gateways/anthropic`,
      [...DESCRIBED, "konveyor.io/provider"],
    ],
    [
      "a new agent",
      AGENT_KIND,
      () => createAgent(agent),
      `POST ${HUB}/agents`,
      ["capabilities", ...DESCRIBED],
    ],
    [
      "a saved agent",
      AGENT_KIND,
      () =>
        updateAgent({
          id: "migration-agent",
          ...agent,
          skills: { add: agent.skills, remove: [] },
          skillCollections: { add: agent.skillCollections, remove: [] },
        }),
      `PUT ${HUB}/agents/migration-agent`,
      ["capabilities", ...DESCRIBED],
    ],
    [
      "a new migration plan",
      WORKFLOW_KIND,
      () => createMigrationPlan(plan),
      `POST ${HUB}/workflows`,
      PLAN_FIELDS,
    ],
    [
      "a saved migration plan",
      WORKFLOW_KIND,
      () => updateMigrationPlan({ id: "to-quarkus", ...plan }),
      `PUT ${HUB}/workflows/to-quarkus`,
      PLAN_FIELDS,
    ],
    [
      "a plan run",
      WORKFLOW_RUN_KIND,
      () =>
        startPlanRuns(
          {
            startId: "20261222-120000-ab12",
            runs: [
              {
                applicationId: 1,
                planId: "to-quarkus",
                targetBranch: "konveyor/migration-1",
                targetProfile: { id: 11 },
                archetype: { id: 2 },
                excludedSkills: [{ id: "house-rules" }],
              },
            ],
          },
          (key) => key
        ),
      `POST ${HUB}/workflowruns`,
      ["archetype", "skills", "targetProfile"],
    ],
    [
      "a test run of an agent",
      AGENT_RUN_KIND,
      () =>
        startAgentTestRun({
          agentId: "migration-agent",
          applicationId: 1,
          task: "Migrate.",
          modelId: "anthropic",
          targetBranch: "konveyor/migration-1",
          addedSkills: [{ id: "house-rules" }],
        }),
      `POST ${HUB}/agentruns`,
      ["skillCards"],
    ],
  ])(
    "sends %s with served fields only",
    async (_what, kind, write, sent, proposed) => {
      expect(await send(kind, write)).toEqual({
        writes: [sent],
        notServed: proposed,
      });
      withoutCapabilities();
      expect(await send(kind, write)).toEqual({
        writes: [sent],
        notServed: [],
      });
    }
  );
});
