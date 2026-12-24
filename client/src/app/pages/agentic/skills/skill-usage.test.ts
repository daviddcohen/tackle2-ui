import { TFunction } from "i18next";

import { AgentUse, Skill, SkillCollection } from "@app/agentic";
import { withoutCapabilities } from "@app/test-config/capabilities";
import { englishT } from "@app/test-config/english-i18n";

import {
  collectionDeleteBlockedReason,
  skillDeleteBlockedReason,
} from "./skill-usage";

// The Hub deletes a skill that is in use without asking, so only these
// reasons protect it.

const UNCHECKED = "Usage could not be checked. Try again later.";

/** A skill with these attachments; undefined means they are not known. */
const skill = (associations?: Skill["associations"]): Skill => ({
  id: "7",
  name: "API compatibility checklist",
  description: "",
  sourceType: "inline",
  associations,
});
const agent = { scope: "agent" as const, resource: { id: "1", name: "A" } };
const application = {
  scope: "application" as const,
  resource: { id: 3, name: "Billing" },
};

const collection = (
  id: string,
  skillIds: string[],
  image?: string
): SkillCollection => ({
  id,
  name: `Collection ${id}`,
  description: "",
  skills: skillIds.map((skillId) => ({ id: skillId, name: skillId })),
  image,
});

const use = (name: string, fields: Partial<AgentUse>): AgentUse => ({
  id: name,
  name,
  modelIds: [],
  skillIds: [],
  collectionIds: [],
  isListed: true,
  ...fields,
});

describe("skillDeleteBlockedReason", () => {
  const reason = skillDeleteBlockedReason.bind(null, englishT as TFunction);

  it("allows the delete of an unused skill", () => {
    expect(
      reason(
        skill([]),
        [collection("1", ["8"])],
        [use("Other", { skillIds: ["8"] })]
      )
    ).toBeUndefined();
  });

  it("blocks while any part of the usage is unknown", () => {
    expect(reason(skill(), [], [])).toBe(UNCHECKED);
    expect(reason(skill([]), undefined, [])).toBe(UNCHECKED);
    expect(reason(skill([]), [], undefined)).toBe(UNCHECKED);
  });

  it("says what to remove the skill from", () => {
    expect(reason(skill([agent, application]), [], [])).toBe(
      "This skill is attached to 1 agent and 1 application. Remove it from them before deleting it."
    );
    expect(reason(skill([]), [collection("1", ["7"])], [])).toBe(
      "This skill is in 1 skill collection. Remove it from that skill collection before deleting it."
    );
  });

  it("names every agent when one was made outside the Hub", () => {
    expect(
      reason(
        skill([agent]),
        [],
        [
          use("Migrator", { skillIds: ["7"] }),
          use("gitops-agent", { skillIds: ["7"], isListed: false }),
        ]
      )
    ).toBe("Used by gitops-agent and Migrator.");
  });

  it("with every capability off, counts agents only", () => {
    withoutCapabilities();
    expect(reason(skill([agent, application]), [], [])).toBe(
      "This skill is attached to 1 agent. Remove it from that agent before deleting it."
    );
  });
});

describe("collectionDeleteBlockedReason", () => {
  const reason = collectionDeleteBlockedReason.bind(
    null,
    englishT as TFunction
  );
  const bundle = collection("bundle", ["plan"], "quay.io/konveyor/skills");

  it("allows the delete of an unused collection, whose skills stay", () => {
    const list = collection("list", ["plan"]);
    expect(
      reason(list, [use("Migrator", { skillIds: ["plan"] })], [list])
    ).toBeUndefined();
    expect(reason(bundle, [], [bundle])).toBeUndefined();
  });

  it("blocks while the usage is unknown", () => {
    expect(reason(bundle, undefined, [bundle])).toBe(UNCHECKED);
    expect(reason(bundle, [], undefined)).toBe(UNCHECKED);
  });

  it("names the agents when one was made outside the Hub", () => {
    expect(
      reason(
        bundle,
        [use("gitops-agent", { collectionIds: ["bundle"], isListed: false })],
        [bundle]
      )
    ).toBe("Used by gitops-agent.");
  });
});
