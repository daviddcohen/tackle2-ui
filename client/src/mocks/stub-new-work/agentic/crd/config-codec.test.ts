/**
 * The configuration plane served as Hub resources: what the catalog holds
 * must read back the same through the Hub routes and the read adapters, and
 * a save that changes nothing must leave the catalog as it was.
 */
import axios from "axios";

import {
  getAgents,
  getModels,
  getProviders,
  getSkillCollections,
  getSkills,
} from "@app/api/rest/agentic";
import {
  HUB_AGENTIC_PATHS as H,
  PROPOSED_AGENTIC_PATHS as P,
} from "@app/api/rest/agentic/paths";
import { server } from "@mocks/server";

import * as catalog from "../catalog";
import { resetAgenticDb } from "../db";
import { resetExecutionWorld } from "../execution";
import { setMockWorld } from "../mock-world";

import handlers from "./handlers";

beforeEach(() => {
  server.use(...handlers);
  resetAgenticDb();
  resetExecutionWorld();
  setMockWorld({ scenario: "configured", stage: 1 });
});

/**
 * Without what any write moves: the update time and, for Models and
 * Providers, the verification (the mock verifies again after every save).
 */
const unmoved = (items: object[]) =>
  items.map((item) => {
    const {
      updateTime: _updateTime,
      verificationStatus: _verificationStatus,
      statusReason: _statusReason,
      lastVerified: _lastVerified,
      ...rest
    } = item as Record<string, unknown>;
    return rest;
  });

/** The kinds, by Hub path, with the catalog list each one serves. */
const KINDS = [
  { path: H.skills, list: catalog.listSkills },
  { path: H.skillCollections, list: catalog.listSkillCollections },
  { path: H.gateways, list: catalog.listModels },
  { path: P.providers, list: catalog.listProviders },
  { path: H.agents, list: catalog.listAgents },
] as const;

describe("the configuration plane as Hub resources", () => {
  it("reads every seeded entity back as the catalog holds it", async () => {
    const sameIds = <T extends { id: string }>(read: T[], held: T[]) =>
      expect(read.map(({ id }) => id)).toEqual(held.map(({ id }) => id));
    sameIds(await getSkills(), catalog.listSkills());
    sameIds(await getSkillCollections(), catalog.listSkillCollections());
    sameIds(await getModels(), catalog.listModels());
    sameIds(await getProviders(), catalog.listProviders());
    sameIds(await getAgents(), catalog.listAgents());

    const skills = await getSkills();
    catalog.listSkills().forEach((held) => {
      const read = skills.find(({ id }) => id === held.id)!;
      expect(read).toMatchObject({
        name: held.name,
        description: held.description,
        sourceType: held.sourceType,
        loadPolicy: held.loadPolicy,
      });
      expect(
        [...(read.associations ?? [])].sort((a, b) =>
          `${a.scope}${a.resource.id}`.localeCompare(
            `${b.scope}${b.resource.id}`
          )
        )
      ).toEqual(
        [...(held.associations ?? [])].sort((a, b) =>
          `${a.scope}${a.resource.id}`.localeCompare(
            `${b.scope}${b.resource.id}`
          )
        )
      );
    });

    const collections = await getSkillCollections();
    catalog.listSkillCollections().forEach((held) => {
      const read = collections.find(({ id }) => id === held.id)!;
      expect(read).toMatchObject({
        name: held.name,
        description: held.description,
        skills: held.skills,
      });
    });

    const models = await getModels();
    catalog.listModels().forEach((held) => {
      const read = models.find(({ id }) => id === held.id)!;
      expect(read).toMatchObject({
        name: held.name,
        description: held.description,
        model: held.model,
        endpoint: held.endpoint,
        provider: held.provider,
        verificationStatus: held.verificationStatus,
        isOrganizationDefault: held.isOrganizationDefault,
      });
    });

    const agents = await getAgents();
    catalog.listAgents().forEach((held) => {
      const read = agents.find(({ id }) => id === held.id)!;
      expect(read).toMatchObject({
        name: held.name,
        description: held.description,
        prompt: held.prompt,
        model: held.model,
        skills: held.skills,
        skillCollections: held.skillCollections,
        capabilities: held.capabilities,
        operatorManaged: held.operatorManaged ?? false,
      });
    });
  });

  it.each(KINDS)(
    "keeps every $path resource as it was on an unchanged save",
    async ({ path, list }) => {
      const before = unmoved(list());
      const { data } = await axios.get<{ metadata: { name: string } }[]>(path);
      expect(data.length).toBeGreaterThan(0);
      for (const { metadata } of data) {
        const { data: item } = await axios.get<{ spec: object }>(
          `${path}/${metadata.name}`
        );
        const { status } = await axios.put(`${path}/${metadata.name}`, {
          metadata: { name: metadata.name },
          spec: item.spec,
        });
        expect(status).toBe(204);
      }
      expect(unmoved(list())).toEqual(before);
    }
  );

  it("names a created resource by its metadata.name", async () => {
    const { status, data } = await axios.post(H.skills, {
      metadata: { name: "house-rules" },
      spec: { displayName: "House rules", inline: "# Rules", type: "rule" },
    });
    expect(status).toBe(201);
    expect(data.metadata.name).toBe("house-rules");
    expect(catalog.getSkill("house-rules")).toMatchObject({
      name: "House rules",
      sourceType: "inline",
      content: "# Rules",
      loadPolicy: "rule",
    });
  });

  it("answers a catalog refusal as the Hub would", async () => {
    const failure = (promise: Promise<unknown>) =>
      promise.then(
        () => undefined,
        (error) => ({
          status: error.response?.status,
          data: error.response?.data,
        })
      );
    // Invalid content keeps its 400.
    expect(
      await failure(
        axios.post(H.skills, {
          metadata: { name: "bad-git" },
          spec: { displayName: "Bad git", source: "" },
        })
      )
    ).toEqual({
      status: 400,
      data: { error: "repoUrl is required for a git Skill." },
    });
    // A conflict is a Kubernetes error: 500.
    const [taken] = catalog.listSkills();
    expect(
      await failure(
        axios.post(H.skills, {
          metadata: { name: "same-name" },
          spec: { displayName: taken.name, inline: "# Rules" },
        })
      )
    ).toEqual({
      status: 500,
      data: { error: `A Skill named "${taken.name}" already exists.` },
    });
  });

  it("deletes a referenced resource as the Hub does, and keeps its references", async () => {
    const usesModel = () =>
      catalog.listAgents().filter((agent) => agent.model.id === "4");
    expect(usesModel().length).toBeGreaterThan(0);
    expect((await axios.delete(`${H.gateways}/4`)).status).toBe(204);
    expect(catalog.listModels().some(({ id }) => id === "4")).toBe(false);
    expect(usesModel().length).toBeGreaterThan(0);
  });

  it("serves the Agent spec fields the catalog does not hold as the last write sent them", async () => {
    type Spec = Record<string, unknown>;
    const read = async (name: string) =>
      (await axios.get<{ spec: Spec }>(`${H.agents}/${name}`)).data.spec;
    const seeded = await read("1");
    // Nobody wrote it: the catalog's encoding, with the default image.
    expect(seeded.image).toEqual(expect.any(String));

    const gitConfig = { userName: "Konveyor", userEmail: "bot@konveyor.io" };
    const execution = { maxTurns: 80 };
    await axios.put(`${H.agents}/1`, {
      spec: { ...seeded, gitConfig, execution },
    });
    expect(await read("1")).toMatchObject({
      image: seeded.image,
      gitConfig,
      execution,
    });
    expect(
      (await axios.get<{ spec: Spec }[]>(H.agents)).data.find(
        (agent) => agent.spec.gitConfig != null
      )?.spec.execution
    ).toEqual(execution);

    // The Hub replaces the spec: a PUT without them loses them.
    const {
      image: _image,
      gitConfig: _gitConfig,
      execution: _execution,
      ...rest
    } = seeded;
    await axios.put(`${H.agents}/1`, { spec: rest });
    const replaced = await read("1");
    expect(replaced).not.toHaveProperty("image");
    expect(replaced).not.toHaveProperty("gitConfig");
    expect(replaced).not.toHaveProperty("execution");
    expect(replaced.prompt).toEqual(seeded.prompt);

    // A delete forgets them: a new Agent of that name starts from its body.
    await axios.delete(`${H.agents}/1`);
    await axios.post(H.agents, {
      metadata: { name: "1" },
      spec: { ...rest, image: "quay.io/example/agent:1" },
    });
    expect(await read("1")).toMatchObject({ image: "quay.io/example/agent:1" });
    expect(await read("1")).not.toHaveProperty("gitConfig");
  });

  it("marks every Model as verifying in partialConfiguration", async () => {
    setMockWorld({ scenario: "partialConfiguration", stage: 1 });
    const { data } = await axios.get<
      { status?: { conditions?: { reason?: string }[] } }[]
    >(H.gateways);
    expect(data.map(({ status }) => status?.conditions?.[0]?.reason)).toEqual(
      data.map(() => "Verifying")
    );
  });
});
