/**
 * The Hub reads of the configuration plane, answered from the fixture graph
 * (`fixture-graph.ts`): each domain fixture goes on the wire through the
 * inverse adapters (`@app/agentic/adapters/inverse`), as the Hub would hold
 * it.
 *
 * A kind's list is its group's fixture (the Agents list also gets the
 * Agents that Skills' `agent` associations name). When its group is not
 * stubbed but another configuration group is, it is made from what the
 * other fixtures reference (an Agent's skills become SkillCards named as
 * the Agent shows them), so a page shows the names its fixtures give. A
 * read by name answers the fixture, else an object a recorded write
 * created, else 404; for a group that is not stubbed but recorded, a bare
 * object (the REST layer reads before it writes). Groups nobody stubbed or
 * recorded are left unanswered, as before.
 */
import type { DefaultBodyType, RestContext, RestHandler } from "msw";

import {
  type Agent,
  type EntityId,
  type ModelProjection,
  type Provider,
  type Skill,
  type SkillCollection,
  agentHasNoModel,
} from "@app/agentic";
import {
  DEFAULT_AGENT_IMAGE,
  DEFAULT_CONTEXT_WINDOW,
} from "@app/agentic/adapters";
import {
  fromAgent,
  fromModel,
  fromProvider,
  fromSkill,
  fromSkillAttachments,
  fromSkillCollection,
} from "@app/agentic/adapters/inverse";
import {
  HUB_AGENTIC_PATHS as H,
  PROPOSED_AGENTIC_PATHS as P,
} from "@app/api/rest/agentic/paths";

import {
  type ConfigKind,
  type ConfigReadGroup,
  type ConfigWriteGroup,
  type HubObject,
  NOT_STUBBED,
  anyStubbed,
  currentGraph,
  knownData,
  literalData,
  noteServed,
  resolveGroup,
  settled,
} from "./fixture-graph";
import { AgenticError, type Res, failure, handler } from "./replies";

const API_VERSION = "konveyor.io/v1alpha1";

interface KindInfo {
  path: string;
  kind: string;
  group: ConfigReadGroup;
  /** The write groups whose writes read this kind first. */
  writers: ConfigWriteGroup[];
  bare: (name: string) => HubObject;
}

export const KINDS: Record<ConfigKind, KindInfo> = {
  skills: {
    path: H.skills,
    kind: "SkillCard",
    group: "skills",
    writers: ["skills", "skillCollections"],
    bare: (name) => ({ metadata: { name }, spec: { inline: "" } }),
  },
  skillCollections: {
    path: H.skillCollections,
    kind: "SkillCollection",
    group: "skillCollections",
    writers: ["skills", "skillCollections"],
    bare: (name) => ({ metadata: { name }, spec: { skills: [] } }),
  },
  gateways: {
    path: H.gateways,
    kind: "Gateway",
    group: "models",
    writers: ["models"],
    bare: (name) => ({
      metadata: { name },
      spec: {
        provider: "",
        endpoint: "",
        credentialRef: { secretName: `${name}-credentials` },
        model: { name: "", contextWindow: DEFAULT_CONTEXT_WINDOW },
      },
    }),
  },
  providers: {
    path: P.providers,
    kind: "Provider",
    group: "providers",
    writers: ["providers", "models"],
    bare: (name) => ({
      metadata: { name },
      spec: { type: "other", endpoint: "" },
    }),
  },
  agents: {
    path: H.agents,
    kind: "Agent",
    group: "agents",
    writers: ["agents", "skills", "skillCollections"],
    bare: (name) => ({
      metadata: { name, labels: { "konveyor.io/managed": "true" } },
      spec: { image: DEFAULT_AGENT_IMAGE },
    }),
  },
};

const asHub = (object: object) => object as unknown as HubObject;

const uniqueById = <T extends { id: unknown }>(items: T[]) => [
  ...new Map(items.map((item) => [String(item.id), item])).values(),
];

/** Agent names each SkillCard's `agent` associations give, by card. */
const associatedAgents = () => {
  const byCard = new Map<string, string[]>();
  for (const skill of literalData("skills") ?? []) {
    for (const association of skill.associations ?? []) {
      if (association.scope !== "agent") continue;
      const agents = byCard.get(String(skill.id)) ?? [];
      byCard.set(String(skill.id), [
        ...agents,
        String(association.resource.id),
      ]);
    }
  }
  return byCard;
};

const skillsOfAgent = (agentId: string) =>
  [...associatedAgents()]
    .filter(([, agents]) => agents.includes(agentId))
    .map(([card]) => card);

/** Domain fixtures -> Hub objects of a kind. */
const encode = (kind: ConfigKind, data: unknown[]): HubObject[] => {
  switch (kind) {
    case "skills":
      return (data as Skill[]).map((skill) => asHub(fromSkill(skill)));
    case "skillCollections":
      return (data as SkillCollection[]).map((collection) =>
        asHub(fromSkillCollection(collection))
      );
    case "gateways":
      return (data as ModelProjection[]).map((model) =>
        asHub(fromModel(model))
      );
    case "providers":
      return (data as Provider[]).map((provider) =>
        asHub(fromProvider(provider))
      );
    case "agents":
      return (data as Agent[]).map((agent) =>
        asHub(fromAgent(agent, skillsOfAgent(String(agent.id))))
      );
  }
};

/** The execution groups whose fixtures name Agents and Skills. */
const EXECUTION_REFERRERS = ["plans", "planRuns", "agentTestRuns"] as const;

/** The Agents the execution fixtures run: plan stages, runs, test runs. */
const executionAgents = () => [
  ...(knownData("plans") ?? []).flatMap(({ stages }) =>
    stages.map(({ agent }) => agent)
  ),
  ...(knownData("planRuns") ?? []).flatMap(({ stageRuns }) =>
    stageRuns.map(({ agent }) => agent)
  ),
  ...(knownData("agentTestRuns") ?? []).flatMap(({ agent }) =>
    agent != null ? [agent] : []
  ),
];

/** The SkillCards the execution fixtures exclude or add. */
const executionSkills = () => [
  ...(knownData("plans") ?? []).flatMap(
    ({ excludedSkills }) => excludedSkills ?? []
  ),
  ...(knownData("planRuns") ?? []).flatMap(
    ({ excludedSkills }) => excludedSkills ?? []
  ),
  ...(knownData("agentTestRuns") ?? []).flatMap(
    ({ addedSkills }) => addedSkills ?? []
  ),
];

/** The objects of a kind the other fixtures reference. */
const referenced = (kind: ConfigKind): HubObject[] => {
  const agents = literalData("agents") ?? [];
  switch (kind) {
    case "skills":
      return encode(
        kind,
        uniqueById([
          ...agents.flatMap((agent) => agent.skills ?? []),
          ...(literalData("skillCollections") ?? []).flatMap(
            (collection) => collection.skills ?? []
          ),
          ...executionSkills(),
        ]).map(
          (ref): Skill => ({
            ...ref,
            description: "",
            sourceType: "inline",
            content: "",
          })
        )
      );
    case "skillCollections":
      return encode(
        kind,
        uniqueById(agents.flatMap((agent) => agent.skillCollections ?? [])).map(
          (ref): SkillCollection => ({ ...ref, description: "", skills: [] })
        )
      );
    case "gateways":
      return encode(
        kind,
        uniqueById(
          agents.flatMap((agent) =>
            agent.model != null && !agentHasNoModel({ model: agent.model })
              ? [agent.model]
              : []
          )
        ).map(
          (ref): ModelProjection => ({
            ...ref,
            provider: { id: "other", name: "other" },
            model: "",
            verificationStatus: "verified",
            isOrganizationDefault: false,
          })
        )
      );
    case "providers":
      return encode(
        kind,
        uniqueById(
          (literalData("models") ?? []).flatMap((model) =>
            model.provider != null ? [model.provider] : []
          )
        ).map(
          (ref): Provider => ({
            ...ref,
            providerType: "other",
            endpoint: "",
            verificationStatus: "verified",
          })
        )
      );
    case "agents":
      return agentsOf([...executionAgents(), ...skillAgents()]);
  }
};

/** The Agents the Skills' `agent` associations name. */
const skillAgents = () =>
  (literalData("skills") ?? []).flatMap((skill) =>
    (skill.associations ?? []).flatMap((association) =>
      association.scope === "agent" ? [association.resource] : []
    )
  );

/** Agents made from references. */
const agentsOf = (refs: { id: EntityId; name: string }[]) =>
  encode(
    "agents",
    uniqueById(refs).map(
      (ref): Agent => ({
        ...ref,
        description: "",
        model: { id: "", name: "" },
        skills: [],
        prompt: "",
        capabilities: [],
        parameters: [],
      })
    )
  );

const isRecordedFor = (kind: ConfigKind) =>
  KINDS[kind].writers.some((group) => currentGraph().recorded.has(group));

type Answer = HubObject[] | HubObject | AgenticError | typeof NOT_STUBBED;

/**
 * Agents the Skills' `agent` associations name that `objects` lack: on the
 * Hub the association is the Agent's reference, so the Agent must be there.
 */
const withAssociatedAgents = (kind: ConfigKind, objects: HubObject[]) => {
  if (kind !== "agents") return objects;
  const names = new Set(objects.map(({ metadata }) => metadata.name));
  return [
    ...objects,
    ...agentsOf(skillAgents()).filter(
      ({ metadata }) => !names.has(metadata.name)
    ),
  ];
};

/** The list of a kind. */
const listOf = async (kind: ConfigKind): Promise<Answer> => {
  const data = await resolveGroup(KINDS[kind].group, {});
  if (data instanceof AgenticError) return data;
  if (data !== NOT_STUBBED) {
    return withAssociatedAgents(kind, encode(kind, data as unknown[]));
  }
  if (anyStubbed()) {
    // What a fixture function names is known once it answered.
    await settled(...EXECUTION_REFERRERS);
    return referenced(kind);
  }
  return isRecordedFor(kind) ? [] : NOT_STUBBED;
};

const notFound = (kind: ConfigKind, name: string) =>
  new AgenticError(
    404,
    `${KINDS[kind].kind.toLowerCase()}s.konveyor.io "${name}" not found`
  );

/** One object of a kind, by name. */
const itemOf = async (kind: ConfigKind, name: string): Promise<Answer> => {
  const data = await resolveGroup(KINDS[kind].group, { id: name });
  if (data instanceof AgenticError) return data;
  const created = currentGraph().created[kind].get(name);
  if (data !== NOT_STUBBED) {
    const item = (data as { id: unknown }[]).find(
      (entry) => String(entry.id) === name
    );
    if (item != null) return encode(kind, [item])[0];
    const associated = withAssociatedAgents(kind, []).find(
      ({ metadata }) => metadata.name === name
    );
    return created ?? associated ?? notFound(kind, name);
  }
  if (created != null) return created;
  if (anyStubbed()) await settled(...EXECUTION_REFERRERS);
  const reference = anyStubbed()
    ? referenced(kind).find(({ metadata }) => metadata.name === name)
    : undefined;
  if (reference != null) return reference;
  if (isRecordedFor(kind)) return KINDS[kind].bare(name);
  return anyStubbed() ? notFound(kind, name) : NOT_STUBBED;
};

const send = (kind: ConfigKind, answer: Answer, res: Res, ctx: RestContext) => {
  if (answer === NOT_STUBBED) return undefined;
  if (answer instanceof AgenticError) return failure(res, ctx, answer);
  if (Array.isArray(answer)) {
    noteServed(kind, answer, true);
    return res(
      ctx.json(
        answer.map((object) => ({
          apiVersion: API_VERSION,
          kind: KINDS[kind].kind,
          ...object,
        })) as DefaultBodyType
      )
    );
  }
  noteServed(kind, [answer], false);
  return res(ctx.json(answer as DefaultBodyType));
};

const kindRoutes = (kind: ConfigKind): RestHandler[] => [
  handler("get", KINDS[kind].path, async (_req, res, ctx) =>
    send(kind, await listOf(kind), res, ctx)
  ),
  handler("get", `${KINDS[kind].path}/:name`, async (req, res, ctx) =>
    send(kind, await itemOf(kind, String(req.params.name)), res, ctx)
  ),
];

/** The models fixture's organization default, or undefined. */
const defaultModelOf = async () => {
  const models = await resolveGroup("models", {});
  if (models instanceof AgenticError || models === NOT_STUBBED)
    return undefined;
  return models.find(({ isOrganizationDefault }) => isOrganizationDefault)?.id;
};

/** Every Hub read of the configuration plane. */
export const configReadHandlers = (): RestHandler[] => [
  ...kindRoutes("skills"),
  ...kindRoutes("skillCollections"),
  ...kindRoutes("gateways"),
  ...kindRoutes("providers"),
  ...kindRoutes("agents"),
  handler("get", P.skillWorkflows, async (req, res, ctx) => {
    const data = await resolveGroup("skillPlans", {
      skillId: String(req.params.name),
    });
    if (data === NOT_STUBBED) return undefined;
    return data instanceof AgenticError
      ? failure(res, ctx, data)
      : res(ctx.json(data));
  }),
  handler("get", P.providerModels, async (req, res, ctx) => {
    const data = await resolveGroup("availableModels", {
      providerId: String(req.params.name),
    });
    if (data === NOT_STUBBED) return undefined;
    return data instanceof AgenticError
      ? failure(res, ctx, data)
      : res(ctx.json(data));
  }),
  handler("get", P.skillAttachments, async (_req, res, ctx) => {
    if (!anyStubbed()) return undefined;
    const skills = await resolveGroup("skills", {});
    if (skills instanceof AgenticError || skills === NOT_STUBBED) {
      return res(ctx.json([]));
    }
    // Skills without `associations` stand for a server that leaves them
    // out. The Hub can only leave out all of them (this list fails), so a
    // fixture where every Skill lacks them fails it; in a mixed fixture
    // they are known.
    if (
      skills.length > 0 &&
      skills.every(({ associations }) => associations === undefined)
    ) {
      return failure(res, ctx, new AgenticError(503));
    }
    return res(ctx.json(fromSkillAttachments(skills)));
  }),
  handler("get", P.defaultGateway, async (_req, res, ctx) => {
    if (!anyStubbed()) return undefined;
    const id = await defaultModelOf();
    return res(ctx.json(id != null ? String(id) : ""));
  }),
];
