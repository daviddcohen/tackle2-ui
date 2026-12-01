import { AgentSkillUse, Skill, SkillCollection } from "@app/agentic";
import { withCapabilities } from "@app/test-config/capabilities";
import { renderHook } from "@app/test-config/test-utils";

import {
  countAgentsUsingSkill,
  useCollectionDeleteBlockedReason,
  useCollectionEditBlockedReason,
  useSkillAttachmentParts,
  useSkillDeleteBlockedReason,
  useSkillReadOnlyReason,
  useSkillUsageParts,
} from "./skill-usage";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);

// The functions the usage hooks return, rendered before each test.
let getSkillUsageParts: ReturnType<typeof useSkillUsageParts>;
let getSkillAttachmentParts: ReturnType<typeof useSkillAttachmentParts>;
let getSkillDeleteBlockedReason: ReturnType<typeof useSkillDeleteBlockedReason>;
let getCollectionDeleteBlockedReason: ReturnType<
  typeof useCollectionDeleteBlockedReason
>;
let getSkillReadOnlyReason: ReturnType<typeof useSkillReadOnlyReason>;
let getCollectionEditBlockedReason: ReturnType<
  typeof useCollectionEditBlockedReason
>;
beforeEach(() => {
  const { result } = renderHook(() => ({
    usageParts: useSkillUsageParts(),
    attachmentParts: useSkillAttachmentParts(),
    skillDeleteBlockedReason: useSkillDeleteBlockedReason(),
    collectionDeleteBlockedReason: useCollectionDeleteBlockedReason(),
    skillReadOnlyReason: useSkillReadOnlyReason(),
    collectionEditBlockedReason: useCollectionEditBlockedReason(),
  }));
  getSkillUsageParts = result.current.usageParts;
  getSkillAttachmentParts = result.current.attachmentParts;
  getSkillDeleteBlockedReason = result.current.skillDeleteBlockedReason;
  getCollectionDeleteBlockedReason =
    result.current.collectionDeleteBlockedReason;
  getSkillReadOnlyReason = result.current.skillReadOnlyReason;
  getCollectionEditBlockedReason = result.current.collectionEditBlockedReason;
});

const skill = (associations?: number): Skill => ({
  id: "7",
  name: "API compatibility checklist",
  description: "",
  sourceType: "inline",
  associations:
    associations == null
      ? undefined
      : Array.from({ length: associations }, (_, i) => ({
          scope: "agent" as const,
          resource: { id: String(i), name: `Agent ${i}` },
        })),
});

const collection = (id: string, skillIds: string[]): SkillCollection => ({
  id,
  name: `Collection ${id}`,
  description: "",
  skills: skillIds.map((skillId) => ({ id: skillId, name: skillId })),
});

/** An Agent's skill use; unlisted (created outside the Hub) by default. */
const use = (
  name: string,
  {
    skillIds = [],
    collectionIds = [],
    isListed = false,
  }: Partial<AgentSkillUse>
): AgentSkillUse => ({ id: name, name, skillIds, collectionIds, isListed });

const archetype = {
  scope: "archetype" as const,
  resource: { id: 1, name: "Java EE Application" },
};
const application = {
  scope: "application" as const,
  resource: { id: 3, name: "Customer Management" },
};

describe("useSkillUsageParts", () => {
  it("counts each type in origin order, collections after agents", () => {
    expect(
      getSkillUsageParts(
        {
          associations: [
            application,
            ...skill(2).associations!,
            archetype,
            { ...application, resource: { id: 4, name: "Billing" } },
          ],
        },
        1
      )
    ).toEqual(["2 agents", "1 collection", "1 archetype", "2 applications"]);
  });

  it("leaves out zero types, and collections that are not loaded", () => {
    expect(getSkillUsageParts(skill(0), 0)).toEqual([]);
    expect(
      getSkillUsageParts({ associations: [archetype] }, undefined)
    ).toEqual(["1 archetype"]);
  });

  it("is unknown when the attachments are unknown", () => {
    expect(getSkillUsageParts(skill(), 2)).toBeUndefined();
  });

  it("names attachments without collections", () => {
    expect(
      getSkillAttachmentParts([archetype, ...skill(1).associations!])
    ).toEqual(["1 agent", "1 archetype"]);
  });

  it("counts the agents given in place of the agent attachments", () => {
    // Every Agent that names the skill, those the Agents list leaves out too.
    const agentCount = countAgentsUsingSkill("7", [
      use("listed-agent", { skillIds: ["7"], isListed: true }),
      use("gitops-agent", { skillIds: ["7"] }),
      use("other-agent", { skillIds: ["8"] }),
    ]);
    expect(agentCount).toBe(2);
    expect(
      getSkillAttachmentParts(
        [archetype, ...skill(1).associations!],
        agentCount
      )
    ).toEqual(["2 agents", "1 archetype"]);
    expect(getSkillAttachmentParts([archetype], 0)).toEqual(["1 archetype"]);
  });
});

describe("useSkillDeleteBlockedReason", () => {
  const skillReason = (s: Skill, collections: SkillCollection[] | undefined) =>
    getSkillDeleteBlockedReason(s, collections, []);

  it("names what it is attached to and its collections", () => {
    expect(skillReason(skill(6), [collection("1", ["7"])])).toBe(
      "This skill is attached to 6 agents, and is in 1 skill collection. Remove it from them before deleting it."
    );
    expect(
      skillReason(
        { ...skill(1), associations: [...skill(1).associations!, archetype] },
        []
      )
    ).toBe(
      "This skill is attached to 1 agent and 1 archetype. Remove it from them before deleting it."
    );
  });

  it("names only the count that blocks", () => {
    expect(skillReason(skill(1), [])).toBe(
      "This skill is attached to 1 agent. Remove it from that agent before deleting it."
    );
    expect(skillReason({ ...skill(0), associations: [application] }, [])).toBe(
      "This skill is attached to 1 application. Remove it from that application before deleting it."
    );
    // Counts things, not types: two agents are "them".
    expect(skillReason(skill(2), [])).toBe(
      "This skill is attached to 2 agents. Remove it from them before deleting it."
    );
    expect(
      skillReason(skill(0), [collection("1", ["7"]), collection("2", ["7"])])
    ).toBe(
      "This skill is in 2 skill collections. Remove it from them before deleting it."
    );
  });

  it("allows the delete of an unused skill", () => {
    expect(skillReason(skill(0), [collection("1", ["8"])])).toBeUndefined();
  });

  it("blocks while usage is unknown", () => {
    const unchecked = "Usage could not be checked. Try again later.";
    expect(skillReason(skill(), [])).toBe(unchecked);
    expect(skillReason(skill(0), undefined)).toBe(unchecked);
    expect(getSkillDeleteBlockedReason(skill(0), [], undefined)).toBe(
      unchecked
    );
  });

  it("names the agents the Agents list leaves out that use the skill", () => {
    // Created with kubectl or GitOps: no konveyor.io/managed label, so
    // `skill.associations` (from the Agents list) does not have them.
    expect(
      getSkillDeleteBlockedReason(
        skill(0),
        [],
        [
          use("gitops-agent", { skillIds: ["7"] }),
          use("listed-agent", { skillIds: ["7"], isListed: true }),
          use("other-agent", { skillIds: ["8"] }),
        ]
      )
    ).toBe(
      "Used by gitops-agent, an agent created outside the Hub that the Agents list does not show. Remove the skill from it before deleting it."
    );
    expect(
      getSkillDeleteBlockedReason(
        skill(0),
        [],
        [
          use("helm-agent", { skillIds: ["7"] }),
          use("gitops-agent", { skillIds: ["7"] }),
        ]
      )
    ).toBe(
      "Used by gitops-agent and helm-agent, agents created outside the Hub that the Agents list does not show. Remove the skill from them before deleting it."
    );
  });

  it("names the agents the Agents list leaves out next to what the skill page lists", () => {
    expect(
      getSkillDeleteBlockedReason(
        skill(1),
        [collection("1", ["7"])],
        [
          use("Agent 0", { skillIds: ["7"], isListed: true }),
          use("gitops-agent", { skillIds: ["7"] }),
        ]
      )
    ).toBe(
      "This skill is attached to 1 agent, and is in 1 skill collection. Remove it from them before deleting it. It is also used by gitops-agent, an agent created outside the Hub that the Agents list does not show."
    );
  });

  it("counts only the agents without Hub-scope skills", () => {
    withCapabilities({ hubScopeSkills: false });
    expect(
      getSkillUsageParts(
        { associations: [application, ...skill(2).associations!, archetype] },
        1
      )
    ).toEqual(["2 agents", "1 collection"]);
    expect(
      skillReason(
        { ...skill(1), associations: [...skill(1).associations!, archetype] },
        []
      )
    ).toBe(
      "This skill is attached to 1 agent. Remove it from that agent before deleting it."
    );
    expect(
      skillReason({ ...skill(0), associations: [application] }, [])
    ).toBeUndefined();
  });
});

describe("useCollectionDeleteBlockedReason", () => {
  it("counts the listed agents that use the collection", () => {
    expect(
      getCollectionDeleteBlockedReason(
        collection("1", []),
        [
          use("a1", { collectionIds: ["1"], isListed: true }),
          use("a2", { collectionIds: ["1", "2"], isListed: true }),
          use("a3", { collectionIds: ["2"], isListed: true }),
        ],
        []
      )
    ).toBe("Used by 2 agents. Remove it from those agents before deleting it.");
    expect(
      getCollectionDeleteBlockedReason(
        collection("3", []),
        [use("a1", { collectionIds: ["1"], isListed: true })],
        []
      )
    ).toBe(undefined);
  });

  it("names the agents the Agents list leaves out that use the collection", () => {
    expect(
      getCollectionDeleteBlockedReason(
        collection("1", []),
        [
          use("gitops-agent", { collectionIds: ["1"] }),
          use("a3", { collectionIds: ["2"], isListed: true }),
        ],
        []
      )
    ).toBe(
      "Used by gitops-agent, an agent created outside the Hub that the Agents list does not show. Remove the collection from it before deleting it."
    );
  });

  it("names the agents the Agents list leaves out next to the listed ones", () => {
    // The Usage column counts the listed agent only: the reason names the
    // other, so the two do not disagree without a word.
    expect(
      getCollectionDeleteBlockedReason(
        collection("1", []),
        [
          use("a1", { collectionIds: ["1"], isListed: true }),
          use("gitops-agent", { collectionIds: ["1"] }),
        ],
        []
      )
    ).toBe(
      "Used by 1 agent and by gitops-agent, created outside the Hub, which the Agents list does not show. Remove the collection from them before deleting it."
    );
  });

  it("blocks while the agents are unknown", () => {
    expect(
      getCollectionDeleteBlockedReason(collection("1", []), undefined, [])
    ).toBe("Usage could not be checked. Try again later.");
  });

  it("names the agents that use a skill an image collection generates", () => {
    const bundle = {
      ...collection("bundle", ["bundle-plan", "bundle-verify"]),
      image: "quay.io/konveyor/skills:latest",
    };
    expect(
      getCollectionDeleteBlockedReason(
        bundle,
        [
          use("migrator", { skillIds: ["bundle-plan"], isListed: true }),
          use("gitops-agent", { skillIds: ["bundle-verify", "other"] }),
          use("a3", { skillIds: ["other"], isListed: true }),
        ],
        [bundle]
      )
    ).toBe(
      "gitops-agent and migrator use skills this collection generates from its image, which are deleted with the collection. Remove those skills from those agents before deleting the collection."
    );
    // A list collection does not delete its skills.
    expect(
      getCollectionDeleteBlockedReason(
        collection("list", ["bundle-plan"]),
        [use("migrator", { skillIds: ["bundle-plan"], isListed: true })],
        undefined
      )
    ).toBe(undefined);
  });

  it("names the other collections that name a skill an image collection generates", () => {
    // Deleting the image collection deletes its cards: a collection that
    // names one turns not Ready, and so do the Agents that use it.
    const bundle = {
      ...collection("bundle", ["bundle-plan", "bundle-verify"]),
      image: "quay.io/konveyor/skills:latest",
    };
    const team = {
      ...collection("team", ["bundle-plan", "house-rules"]),
      name: "Team skills",
    };
    const other = { ...collection("other", ["house-rules"]), name: "Other" };
    expect(
      getCollectionDeleteBlockedReason(bundle, [], [bundle, team, other])
    ).toBe(
      "The collection Team skills names skills this collection generates from its image, which are deleted with this collection. Remove those skills from that collection before deleting this one."
    );
    expect(
      getCollectionDeleteBlockedReason(
        bundle,
        [use("migrator", { skillIds: ["bundle-verify"], isListed: true })],
        [bundle, team, other]
      )
    ).toBe(
      "migrator and the collection Team skills use skills this collection generates from its image, which are deleted with this collection. Remove those skills from them before deleting this one."
    );
    expect(getCollectionDeleteBlockedReason(bundle, [], [bundle, other])).toBe(
      undefined
    );
  });

  it("blocks an image collection's delete while the collections are unknown", () => {
    const bundle = {
      ...collection("bundle", ["bundle-plan"]),
      image: "quay.io/konveyor/skills:latest",
    };
    expect(getCollectionDeleteBlockedReason(bundle, [], undefined)).toBe(
      "Usage could not be checked. Try again later."
    );
  });
});

describe("read-only skills and collections", () => {
  it("names the collection that generates a skill, and the operator's skills", () => {
    const generated: Skill = { ...skill(), generatedBy: "bundle" };
    expect(
      getSkillReadOnlyReason(generated, [
        { ...collection("bundle", []), name: "Konveyor bundle" },
      ])
    ).toBe(
      "Generated from the image of skill collection Konveyor bundle. Each read of the image overwrites it, and deleting the collection deletes it."
    );
    // Before the collections are known, the label's collection name.
    expect(getSkillReadOnlyReason(generated, undefined)).toMatch(
      /skill collection bundle\./
    );
    expect(
      getSkillReadOnlyReason({ ...skill(), operatorManaged: true }, [])
    ).toBe("Managed by Konveyor. Changes are reverted automatically.");
    expect(getSkillReadOnlyReason(skill(), [])).toBe(undefined);
  });

  it("blocks Edit of a collection whose skills come from an image", () => {
    expect(
      getCollectionEditBlockedReason({
        ...collection("bundle", []),
        image: "quay.io/konveyor/skills:latest",
      })
    ).toBe(
      "Its skills come from the image quay.io/konveyor/skills:latest and cannot be changed here."
    );
    expect(getCollectionEditBlockedReason(collection("list", []))).toBe(
      undefined
    );
  });
});
