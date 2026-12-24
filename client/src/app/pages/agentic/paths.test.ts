import { matchRoutes } from "react-router";

import { DevPaths } from "@app/Paths";
import { SkillAssociation } from "@app/agentic";
import { Archetype } from "@app/api/models";
import {
  planRunPath,
  skillAssociationPath,
  stageRunPath,
} from "@app/pages/agentic/paths";
import { applicationSkillsPath } from "@app/pages/applications/paths";
import {
  archetypePath,
  targetProfileOwnerPath,
  targetProfilePath,
} from "@app/pages/archetypes/paths";

const archetypes = [
  { id: 1, name: "Java EE Application", profiles: [{ id: 11, name: "Q" }] },
  { id: 2, name: "Node.js Service", profiles: [{ id: 21, name: "N" }] },
  { id: 3, name: "No profiles" },
] as Archetype[];

const association = (
  scope: SkillAssociation["scope"],
  id: number | string
): SkillAssociation =>
  ({ scope, resource: { id, name: "Resource" } }) as SkillAssociation;

describe("entity paths", () => {
  it("names a plan run by its name, and nests its stages under it", () => {
    expect(planRunPath("java-ee-to-quarkus-x7k2p")).toBe(
      "/plan-runs/java-ee-to-quarkus-x7k2p"
    );
    expect(stageRunPath("java-ee-to-quarkus-x7k2p", "migrate")).toBe(
      "/plan-runs/java-ee-to-quarkus-x7k2p/stages/migrate"
    );
  });

  it("encodes a name once, so its page reads the same name back", () => {
    const name = "java ee/50%";
    const path = planRunPath(name);
    expect(path).toBe("/plan-runs/java%20ee%2F50%25");
    const [match] = matchRoutes([{ path: DevPaths.planRunDetails }], path)!;
    expect(match.params).toEqual({ planRunName: name });
  });

  it("opens an archetype as the selected drawer item of the archetypes table, on Details, which lists its skills", () => {
    expect(archetypePath(4)).toBe("/archetypes?ar%3AactiveItem=4");
  });

  it("opens an application on its Skills tab", () => {
    expect(applicationSkillsPath(3)).toBe("/applications/3?tab=skills");
  });

  it("opens a target profile on its row of its owner's target profiles page", () => {
    expect(targetProfilePath(1, 11)).toBe(
      "/archetypes/1/target-profiles#target-profile-11"
    );
  });

  it("opens a target profile on the archetype that owns it, when known", () => {
    expect(targetProfileOwnerPath(21, archetypes)).toBe(
      "/archetypes/2/target-profiles#target-profile-21"
    );
    expect(targetProfileOwnerPath(99, archetypes)).toBeUndefined();
  });

  it.each([
    [association("agent", "7"), "/agents/7"],
    [association("application", 5), "/applications/5?tab=skills"],
    [association("archetype", 2), "/archetypes?ar%3AactiveItem=2"],
    [
      association("targetProfile", 21),
      "/archetypes/2/target-profiles#target-profile-21",
    ],
  ])("links a %j association to %s", (value, expected) => {
    expect(skillAssociationPath(value, archetypes)).toBe(expected);
  });

  it("has no link for a target profile whose owning archetype is unknown", () => {
    expect(
      skillAssociationPath(association("targetProfile", 99), archetypes)
    ).toBeUndefined();
    expect(
      skillAssociationPath(association("targetProfile", 11), [])
    ).toBeUndefined();
  });
});
