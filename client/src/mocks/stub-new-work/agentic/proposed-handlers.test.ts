/**
 * The proposed configuration routes, driven through the REST client: they
 * answer from the same catalog as the Hub routes.
 */
import axios, { isAxiosError } from "axios";

import {
  getAvailableModels,
  getModels,
  getSkillById,
  setDefaultModel,
  updateSkill,
} from "@app/api/rest/agentic";
import { PROPOSED_AGENTIC_PATHS as P } from "@app/api/rest/agentic/paths";
import { server } from "@mocks/server";

import { db, resetAgenticDb } from "./db";
import { resetExecutionWorld } from "./execution";
import handlers from "./handlers";
import { setMockWorld } from "./mock-world";

const statusOf = async (promise: Promise<unknown>) => {
  try {
    await promise;
    return 200;
  } catch (error) {
    if (isAxiosError(error)) return error.response?.status;
    throw error;
  }
};

beforeEach(() => {
  server.use(...handlers);
  resetAgenticDb();
  resetExecutionWorld();
  setMockWorld({ scenario: "configured", stage: 1 });
});

describe("the default Model setting", () => {
  it("reads and writes the default as a Gateway name", async () => {
    const { data } = await axios.get(P.defaultGateway);
    expect(db.models.find(({ id }) => id === data)?.isOrganizationDefault).toBe(
      true
    );
    const other = db.models.find(({ id }) => id !== data)!;
    await setDefaultModel(other.id);
    expect((await axios.get(P.defaultGateway)).data).toBe(other.id);
    expect(
      (await getModels()).filter((model) => model.isOrganizationDefault)
    ).toEqual([expect.objectContaining({ id: other.id })]);
  });

  it("reads an empty name without a default, and refuses an unknown Gateway", async () => {
    db.models.forEach((model) => {
      model.isOrganizationDefault = false;
    });
    expect((await axios.get(P.defaultGateway)).data).toBe("");
    expect(await statusOf(axios.put(P.defaultGateway, '"nope"'))).toBe(404);
    expect(await statusOf(axios.put(P.defaultGateway, { name: "1" }))).toBe(
      400
    );
  });
});

describe("provider models", () => {
  it("lists what a provider's endpoint offers, and 404s an unknown one", async () => {
    expect((await getAvailableModels("1")).length).toBeGreaterThan(0);
    expect(await statusOf(getAvailableModels("9999"))).toBe(404);
    setMockWorld({ scenario: "initial" });
    expect(await statusOf(getAvailableModels("1"))).toBe(404);
  });
});

describe("skill attachments", () => {
  it("replaces a skill's Hub-scope attachments and keeps its agents", async () => {
    const skill = db.skills.find(({ id }) =>
      db.agents.some((agent) => agent.skills.some((s) => s.id === id))
    )!;
    const read = await getSkillById(skill.id);
    const agentScope = (read.associations ?? []).filter(
      ({ scope }) => scope === "agent"
    );
    expect(agentScope.length).toBeGreaterThan(0);

    await updateSkill({
      ...read,
      associations: [
        ...agentScope.map(({ resource }) => ({
          scope: "agent" as const,
          resource: { id: String(resource.id) },
        })),
        { scope: "application" as const, resource: { id: 1 } },
      ],
    });

    const after = await getSkillById(skill.id);
    expect(
      (after.associations ?? []).filter(({ scope }) => scope !== "agent")
    ).toEqual([
      { scope: "application", resource: expect.objectContaining({ id: 1 }) },
    ]);
    expect(
      (after.associations ?? [])
        .filter(({ scope }) => scope === "agent")
        .map(({ resource }) => resource.id)
        .sort()
    ).toEqual(agentScope.map(({ resource }) => resource.id).sort());
  });

  it("answers 400 for a bad body and 404 for an unknown skill", async () => {
    expect(
      await statusOf(
        axios.put(P.skillCardAttachments.replace(":name", "1"), {})
      )
    ).toBe(400);
    expect(
      await statusOf(
        axios.put(P.skillCardAttachments.replace(":name", "9999"), {
          attachments: [],
        })
      )
    ).toBe(404);
  });
});
