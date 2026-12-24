import type * as Crd from "@app/api/agentic/contract";

import {
  controllerObject,
  hubReply,
  serveHub,
  writesOf,
} from "./__fixtures__/hub-server";
import { SkillOwner, changeSkillAttachments } from "./skill-attachments";

const HUB = "/hub/agentic";

/** The read that finds each skill the tests attach. */
const skillReads = Object.fromEntries(
  ["house-rules", "plan"].map((name) => [
    `GET ${HUB}/skills/${name}`,
    { metadata: { name }, spec: { inline: "# Skill" } },
  ])
);
const agent = controllerObject("Agent", "migration-agent");

const collection = (
  name: string,
  spec: Crd.SkillCollection["spec"]
): Crd.SkillCollection => ({ metadata: { name }, spec });

const agentOwner = (id: string): SkillOwner => ({
  type: "agent",
  id,
  name: id,
});
const collectionOwner = (id: string): SkillOwner => ({
  type: "skillCollection",
  id,
  name: id,
});
const archetype: SkillOwner = { type: "archetype", id: 3, name: "Java EE" };
const profile: SkillOwner = {
  type: "targetProfile",
  id: 8,
  name: "Quarkus",
};
const application: SkillOwner = {
  type: "application",
  id: 12,
  name: "Inventory",
};

describe("changeSkillAttachments", () => {
  it("sends every archetype, target profile and application change in one PATCH", async () => {
    const requests = serveHub({});
    const result = await changeSkillAttachments({
      skillId: "house-rules",
      attach: [archetype, application],
      detach: [profile],
    });
    expect(requests).toEqual([
      {
        method: "PATCH",
        path: `${HUB}/skills/house-rules/attachments`,
        query: "",
        body: {
          add: [
            { scope: "archetype", resource: { id: 3 } },
            { scope: "application", resource: { id: 12 } },
          ],
          remove: [{ scope: "targetProfile", resource: { id: 8 } }],
        },
      },
    ]);
    expect(result).toEqual({
      done: [archetype, application, profile],
      failed: [],
    });
  });

  it("sends the PATCH when the only change is to detach", async () => {
    const requests = serveHub({});
    const result = await changeSkillAttachments({
      skillId: "house-rules",
      detach: [archetype],
    });
    expect(requests.map(({ body }) => body)).toEqual([
      { add: [], remove: [{ scope: "archetype", resource: { id: 3 } }] },
    ]);
    expect(result).toEqual({ done: [archetype], failed: [] });
  });

  it("reads each Agent, then writes its skillCards with the skill added or removed", async () => {
    const other = {
      ...agent,
      metadata: { name: "other" },
      spec: { ...agent.spec, skillCards: [{ ref: "plan" }] },
    };
    const requests = serveHub({
      ...skillReads,
      [`GET ${HUB}/agents/migration-agent`]: agent,
      [`GET ${HUB}/agents/other`]: other,
    });
    const result = await changeSkillAttachments({
      skillId: "plan",
      attach: [agentOwner("migration-agent")],
      detach: [agentOwner("other")],
    });
    expect(result.failed).toEqual([]);
    const puts = requests.filter(({ method }) => method === "PUT");
    expect(puts).toEqual([
      expect.objectContaining({
        path: `${HUB}/agents/migration-agent`,
        body: {
          metadata: { name: "migration-agent" },
          spec: {
            ...agent.spec,
            skillCards: [{ ref: "javaee-to-quarkus" }, { ref: "plan" }],
          },
        },
      }),
      expect.objectContaining({
        path: `${HUB}/agents/other`,
        body: {
          metadata: { name: "other" },
          spec: { ...other.spec, skillCards: [] },
        },
      }),
    ]);
  });

  it("adds a collection entry named after the card, unique among the entries", async () => {
    const mine = collection("mine", {
      skills: [
        { name: "plan", skillCardRef: "javaee-to-quarkus" },
        { name: "rules", source: "https://example.com/rules.git" },
      ],
    });
    const requests = serveHub({
      ...skillReads,
      [`GET ${HUB}/skillcollections/mine`]: mine,
    });
    const result = await changeSkillAttachments({
      skillId: "plan",
      attach: [collectionOwner("mine")],
    });
    expect(result.failed).toEqual([]);
    expect(requests.find(({ method }) => method === "PUT")?.body).toEqual({
      metadata: { name: "mine" },
      spec: {
        ...mine.spec,
        skills: [
          { name: "plan", skillCardRef: "javaee-to-quarkus" },
          { name: "rules", source: "https://example.com/rules.git" },
          { name: "plan-2", skillCardRef: "plan" },
        ],
      },
    });
  });

  it("removes a collection entry and keeps the source entries", async () => {
    const mine = collection("mine", {
      skills: [
        { name: "plan", skillCardRef: "plan" },
        { name: "rules", source: "https://example.com/rules.git" },
      ],
    });
    const requests = serveHub({ [`GET ${HUB}/skillcollections/mine`]: mine });
    await changeSkillAttachments({
      skillId: "plan",
      detach: [collectionOwner("mine")],
    });
    expect(requests.find(({ method }) => method === "PUT")?.body).toEqual({
      metadata: { name: "mine" },
      spec: {
        ...mine.spec,
        skills: [{ name: "rules", source: "https://example.com/rules.git" }],
      },
    });
  });

  it.each([
    [
      "an operator-managed agent",
      agentOwner("migration-plan-agent"),
      `GET ${HUB}/agents/migration-plan-agent`,
      controllerObject("Agent", "migration-plan-agent"),
      "attach",
      "operatorManaged",
    ],
    [
      "an operator-managed collection",
      collectionOwner("java-migration-skills"),
      `GET ${HUB}/skillcollections/java-migration-skills`,
      controllerObject("SkillCollection", "java-migration-skills"),
      "attach",
      "operatorManaged",
    ],
    [
      "the collection's last entry",
      collectionOwner("mine"),
      `GET ${HUB}/skillcollections/mine`,
      collection("mine", {
        skills: [{ name: "house-rules", skillCardRef: "house-rules" }],
      }),
      "detach",
      "lastSkill",
    ],
  ] as const)(
    "refuses %s before writing it",
    async (_, owner, route, current, change, refusal) => {
      const requests = serveHub({ ...skillReads, [route]: current });
      const result = await changeSkillAttachments({
        skillId: "house-rules",
        [change]: [owner],
      });
      expect(result.failed).toEqual([{ owner, refusal, message: refusal }]);
      expect(writesOf(requests)).toEqual([]);
    }
  );

  it("goes on past a failure and names each owner that failed", async () => {
    serveHub({
      ...skillReads,
      [`GET ${HUB}/agents/migration-agent`]: agent,
      [`GET ${HUB}/agents/gone`]: hubReply(404, {
        error: 'agents.konveyor.io "gone" not found',
      }),
    });
    const result = await changeSkillAttachments({
      skillId: "plan",
      attach: [agentOwner("gone"), agentOwner("migration-agent"), archetype],
    });
    expect(result.done).toEqual([agentOwner("migration-agent"), archetype]);
    expect(result.failed).toEqual([
      {
        owner: agentOwner("gone"),
        message: 'agents.konveyor.io "gone" not found',
      },
    ]);
  });

  // The controller would hold every run of an agent that names it.
  it("attaches to no agent a skill that is gone, and still detaches it", async () => {
    const other = {
      metadata: { name: "other" },
      spec: { ...agent.spec, skillCards: [{ ref: "deleted" }] },
    };
    const requests = serveHub({
      [`GET ${HUB}/agents/migration-agent`]: agent,
      [`GET ${HUB}/agents/other`]: other,
    });
    const result = await changeSkillAttachments({
      skillId: "deleted",
      attach: [agentOwner("migration-agent")],
      detach: [agentOwner("other")],
    });
    expect(result.failed).toHaveLength(1);
    expect(result.done).toEqual([agentOwner("other")]);
    expect(writesOf(requests)).toEqual([`PUT ${HUB}/agents/other`]);
  });
});
