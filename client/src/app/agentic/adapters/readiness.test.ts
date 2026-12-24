import type { Condition } from "@app/api/agentic/contract";

import { toSkill, toSkillCollection } from "./index";

// Conditions as the controller sets them (agentic-controller
// internal/controller: the skillcard and skillcollection reconcilers).

const ready = (
  status: Condition["status"],
  reason: string,
  message = "",
  observedGeneration = 2
): Condition => ({
  type: "Ready",
  status,
  reason,
  message,
  observedGeneration,
});

const skillWith = (...conditions: Condition[]) =>
  toSkill({
    metadata: { name: "rules", generation: 2 },
    spec: { image: "quay.io/konveyor/skills:1" },
    status: { conditions },
  });

describe("readiness", () => {
  it("is the controller's Ready condition, with its message", () => {
    expect(skillWith(ready("True", "Ready")).readiness).toEqual({
      ready: true,
    });
    expect(
      skillWith(ready("False", "InvalidSkillContent", "no frontmatter"))
        .readiness
    ).toEqual({ ready: false, message: "no frontmatter" });
  });

  it("is unknown until the controller reports on the last edit", () => {
    const edited = skillWith(ready("False", "Invalid", "no frontmatter", 1));
    expect(edited.readiness).toBeUndefined();
  });

  it("is not ready for a skill whose image cannot be found", () => {
    expect(
      skillWith(ready("True", "ImageReferenceSet"), {
        type: "Resolvable",
        status: "False",
        reason: "ArtifactMissing",
        message: "image not found",
      }).readiness
    ).toEqual({ ready: false, message: "image not found" });
  });

  it("does not call a collection whose image is still being read not ready", () => {
    const collectionWith = (reason: string) =>
      toSkillCollection({
        metadata: { name: "bundle", generation: 2 },
        spec: { image: "quay.io/konveyor/skills:1" },
        status: { conditions: [ready("False", reason, "why")] },
      });
    const reading = collectionWith("Enumerating");
    expect(reading.isEnumerating).toBe(true);
    expect(reading.readiness).toBeUndefined();
    expect(collectionWith("EnumerationFailed").readiness).toEqual({
      ready: false,
      message: "why",
    });
  });
});
