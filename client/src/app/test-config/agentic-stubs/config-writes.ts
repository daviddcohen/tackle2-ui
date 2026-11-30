/**
 * The Hub writes of the configuration plane, decoded back into the domain
 * payloads the app passed to the REST functions (what `recordAgenticWrites`
 * logs), through the inverse adapters.
 *
 * Most operations are one request. Three are several on the Hub, and are
 * rebuilt from them against what the app read just before (the fixture
 * graph's served objects):
 * - `skills.setCollections`: one SkillCollection PUT per changed
 *   collection, each adding or removing the card;
 * - `skillCollections.setAgents`: one Agent PUT per changed Agent (the
 *   `agents` of `skillCollections.create` are only checked before the POST,
 *   then written this way);
 * - the `associations` of `skills.create` and `skills.update`: Agent PUTs
 *   (the `agent` scope) and one PUT of the card's attachments (the Hub
 *   scopes), filled into the create or update payload already logged.
 * A PUT the Hub cannot tell apart (an Agent PUT that only toggles one
 * collection) goes to the operation the test expects. A fan-out that changes
 * nothing sends no request, so it logs nothing: such assertions belong in
 * the REST tests.
 */
import type { RestContext, RestHandler, RestRequest } from "msw";

import {
  toAgent,
  toDisplayName,
  toModel,
  toProvider,
  toSkill,
  toSkillCollection,
} from "@app/agentic/adapters";
import {
  fromAgent,
  fromModel,
  fromProvider,
  fromSkill,
  fromSkillCollection,
  toAgentRequestOf,
  toModelRequestOf,
  toProviderRequestOf,
  toSkillCollectionRequestOf,
  toSkillRequestOf,
} from "@app/agentic/adapters/inverse";
import type * as Crd from "@app/api/agentic/contract";
import type {
  AttachedSkillsRequest,
  ProposedAgentResource,
  ProposedGateway,
  ProposedSkillCollection,
  ProviderResource,
  SkillAttachmentsRequest,
} from "@app/api/agentic/proposed";
import {
  HUB_AGENTIC_PATHS as H,
  PROPOSED_AGENTIC_PATHS as P,
} from "@app/api/rest/agentic/paths";

import { KINDS } from "./config-reads";
import {
  type ConfigKind,
  type ConfigWriteGroup,
  type HubObject,
  type SkillWrite,
  currentGraph,
} from "./fixture-graph";
import {
  AgenticError,
  type Res,
  defaultReply,
  failure,
  handler,
  resolveReply,
} from "./replies";
import { reportUnexpected } from "./unexpected";

export type Outcome =
  | { kind: "ok"; body?: unknown }
  | { kind: "error"; error: AgenticError }
  | { kind: "unexpected"; name: string };

const recording = (group: string) => currentGraph().recorded.get(group);

/** Logs a decoded payload under the group's operation. */
export const log = (group: string, op: string, payload: unknown) => {
  const payloads = recording(group)?.log[op];
  payloads?.push(payload);
};

/** The reply the test gave the operation, for `payload`. */
export const answer = async (
  group: string,
  op: string,
  payload: unknown,
  report = true
): Promise<Outcome> => {
  const reply = recording(group)?.expected[op];
  const name = `${group}.${op}`;
  if (reply === undefined) {
    if (report) reportUnexpected(name, payload);
    return { kind: "unexpected", name };
  }
  if (reply === defaultReply) return { kind: "ok" };
  const body = await resolveReply(
    reply as Parameters<typeof resolveReply>[0],
    payload
  );
  return body instanceof AgenticError
    ? { kind: "error", error: body }
    : { kind: "ok", body };
};

export const respond = (
  outcome: Outcome,
  res: Res,
  ctx: RestContext,
  ok: (body: unknown) => ReturnType<Res>
) => {
  switch (outcome.kind) {
    case "unexpected":
      return res(
        ctx.status(500),
        ctx.json({ message: `Unexpected agentic write ${outcome.name}` })
      );
    case "error":
      return failure(res, ctx, outcome.error);
    default:
      return ok(outcome.body);
  }
};

const noContent = (res: Res, ctx: RestContext) => () => res(ctx.status(204));

export const bodyOf = async <T>(req: RestRequest): Promise<T> => {
  const text = await req.text();
  return (text === "" ? undefined : JSON.parse(text)) as T;
};

const stable = (value: unknown): string =>
  JSON.stringify(value, (_key, inner: unknown) =>
    inner != null && typeof inner === "object" && !Array.isArray(inner)
      ? Object.fromEntries(
          Object.entries(inner as Record<string, unknown>).sort(([a], [b]) =>
            a.localeCompare(b)
          )
        )
      : inner
  );

const without = (spec: Record<string, unknown>, keys: string[]) =>
  Object.fromEntries(
    Object.entries(spec).filter(([key]) => !keys.includes(key))
  );

/** The one ref a list of refs gained or lost, or undefined. */
const toggled = (before: string[], after: string[]) => {
  const added = after.filter((ref) => !before.includes(ref));
  const removed = before.filter((ref) => !after.includes(ref));
  const changes = [...added, ...removed];
  return changes.length === 1
    ? { ref: changes[0], added: added.length === 1 }
    : undefined;
};

const served = (kind: ConfigKind, name: string) =>
  currentGraph().served[kind].get(name);

/** The display name a PUT keeps: its proposed one, else the one served. */
const nameOf = (kind: ConfigKind, name: string, body: HubObject) => {
  const current = served(kind, name);
  const proposed = body.spec.displayName;
  if (typeof proposed === "string" && proposed.trim() !== "") {
    return proposed.trim();
  }
  return current != null
    ? toDisplayName(current.metadata as Crd.ObjectMeta, current.spec)
    : name;
};

// ----------------------------------------------------------- one request

interface Crud {
  group: ConfigWriteGroup;
  kind: ConfigKind;
  path: string;
  /** POST body -> create payload. */
  created: (body: HubObject) => unknown;
  /** PUT body -> update payload (without the id). */
  updated: (body: HubObject, name: string) => unknown;
  /** A create reply (a domain entity) over the created object. */
  encode: (body: HubObject, reply: object) => HubObject;
  /** Runs after a create or update is logged. */
  afterWrite?: (name: string, payload: unknown) => void;
}

const crudHandlers = ({
  group,
  kind,
  path,
  created,
  updated,
  encode,
  afterWrite,
}: Crud): RestHandler[] => [
  handler("post", path, async (req, res, ctx) => {
    if (recording(group) == null) return undefined;
    const body = await bodyOf<HubObject>(req);
    const payload = created(body);
    log(group, "create", payload);
    const outcome = await answer(group, "create", payload);
    return respond(outcome, res, ctx, (reply) => {
      const object =
        reply != null && typeof reply === "object" ? encode(body, reply) : body;
      const name = object.metadata.name ?? "";
      currentGraph().created[kind].set(name, object);
      afterWrite?.(name, payload);
      return res(ctx.status(201), ctx.json(object));
    });
  }),
  handler("put", `${path}/:name`, async (req, res, ctx) => {
    if (recording(group) == null) return undefined;
    const name = String(req.params.name);
    const body = await bodyOf<HubObject>(req);
    const payload = { id: name, ...(updated(body, name) as object) };
    log(group, "update", payload);
    afterWrite?.(name, payload);
    return respond(
      await answer(group, "update", payload),
      res,
      ctx,
      noContent(res, ctx)
    );
  }),
  handler("delete", `${path}/:name`, async (req, res, ctx) => {
    if (recording(group) == null) return undefined;
    const name = String(req.params.name);
    log(group, "delete", name);
    return respond(
      await answer(group, "delete", name),
      res,
      ctx,
      noContent(res, ctx)
    );
  }),
];

const asHub = (object: object) => object as unknown as HubObject;

// ------------------------------------------------- Skills and associations

const skillWrite = (card: string) => currentGraph().skillWrites.get(card);

/** The Agents the served list shows using the card. */
const agentsUsing = (card: string) =>
  currentGraph().servedOrder.agents.filter((name) =>
    ((served("agents", name)?.spec.skillCards ?? []) as { ref: string }[]).some(
      ({ ref }) => ref === card
    )
  );

const fillAssociations = (write: SkillWrite) => {
  write.entry.associations = [
    ...(write.agents ?? []).map((id) => ({
      scope: "agent",
      resource: { id },
    })),
    ...write.hub,
  ];
};

const openSkillWrite = (card: string, payload: unknown) => {
  currentGraph().skillWrites.set(card, {
    entry: payload as SkillWrite["entry"],
    hub: [],
  });
};

/** An Agent PUT that adds or removes the card of a Skill being saved. */
const toggleAgentSkill = (card: string, agent: string, added: boolean) => {
  const write = skillWrite(card);
  if (write == null) return;
  const agents = (write.agents ??= agentsUsing(card)).filter(
    (name) => name !== agent
  );
  write.agents = added ? [...agents, agent] : agents;
  fillAssociations(write);
};

const attachmentHandlers = (): RestHandler[] => [
  handler("put", P.skillCardAttachments, async (req, res, ctx) => {
    if (recording("skills") == null) return undefined;
    const card = String(req.params.name);
    const { attachments } = await bodyOf<SkillAttachmentsRequest>(req);
    const write = skillWrite(card);
    if (write != null) {
      write.agents ??= agentsUsing(card);
      write.hub = attachments.map(({ scope, resource }) => ({
        scope,
        resource: { id: resource.id },
      }));
      fillAssociations(write);
    }
    return res(ctx.status(204));
  }),
];

// ---------------------------------------------------------------- fan-outs

/**
 * Adds a request to the fan-out operation it belongs to: the entry of the
 * same key since the last list read, else a new entry with the members the
 * list showed. Members keep the list's order, and added ones follow in the
 * order of their requests (the REST layer writes in list order). Answers
 * with the operation's reply.
 */
const fanOut = async (
  group: ConfigWriteGroup,
  op: string,
  kind: ConfigKind,
  key: string,
  initial: () => string[],
  member: string,
  added: boolean,
  toEntry: (members: string[]) => Record<string, unknown>
) => {
  const graph = currentGraph();
  const epoch = graph.listReads[kind];
  const id = `${group}.${op}:${key}`;
  let current = graph.fanOuts.get(id);
  const isNew = current == null || current.epoch !== epoch;
  if (current == null || isNew) {
    current = { epoch, members: initial(), entry: toEntry([]) };
    graph.fanOuts.set(id, current);
    log(group, op, current.entry);
  }
  const members = current.members.filter((name) => name !== member);
  current.members = added ? [...members, member] : members;
  Object.assign(current.entry, toEntry(current.members));
  return answer(group, op, current.entry, isNew);
};

const refsOf = (refs: unknown, key: "ref" | "skillCardRef") =>
  ((refs ?? []) as Record<string, string | undefined>[]).flatMap((entry) =>
    entry[key] != null ? [entry[key] as string] : []
  );

/** Which recorded operation takes a PUT that fits several. */
const pick = (
  candidates: { group: ConfigWriteGroup; op: string }[]
): { group: ConfigWriteGroup; op: string } | undefined => {
  const recorded = candidates.filter(({ group }) => recording(group) != null);
  return (
    recorded.find(
      ({ group, op }) => recording(group)?.expected[op] !== undefined
    ) ?? recorded[0]
  );
};

const collectionPut = (): RestHandler =>
  handler("put", `${H.skillCollections}/:name`, async (req, res, ctx) => {
    const name = String(req.params.name);
    const body = await bodyOf<HubObject>(req);
    const before = served("skillCollections", name);
    const change =
      before != null &&
      stable(without(before.spec, ["skills"])) ===
        stable(without(body.spec, ["skills"]))
        ? toggled(
            refsOf(before.spec.skills, "skillCardRef"),
            refsOf(body.spec.skills, "skillCardRef")
          )
        : undefined;
    const target = pick([
      ...(change != null
        ? [{ group: "skills" as const, op: "setCollections" }]
        : []),
      { group: "skillCollections", op: "update" },
    ]);
    if (target == null) return undefined;
    if (target.op === "setCollections" && change != null) {
      const outcome = await fanOut(
        "skills",
        "setCollections",
        "skillCollections",
        change.ref,
        () =>
          currentGraph().servedOrder.skillCollections.filter((collection) =>
            refsOf(
              served("skillCollections", collection)?.spec.skills,
              "skillCardRef"
            ).includes(change.ref)
          ),
        name,
        change.added,
        (members) => ({
          skillId: change.ref,
          collections: members.map((id) => ({ id })),
        })
      );
      return respond(outcome, res, ctx, noContent(res, ctx));
    }
    const payload = {
      id: name,
      ...toSkillCollectionRequestOf(
        body as unknown as ProposedSkillCollection,
        nameOf("skillCollections", name, body)
      ),
    };
    log("skillCollections", "update", payload);
    return respond(
      await answer("skillCollections", "update", payload),
      res,
      ctx,
      noContent(res, ctx)
    );
  });

const agentPut = (): RestHandler =>
  handler("put", `${H.agents}/:name`, async (req, res, ctx) => {
    const name = String(req.params.name);
    const body = await bodyOf<HubObject>(req);
    const before = served("agents", name);
    const same =
      before != null &&
      stable(without(before.spec, ["skillCards", "skillCollections"])) ===
        stable(without(body.spec, ["skillCards", "skillCollections"]));
    const cards = same
      ? toggled(
          refsOf(before?.spec.skillCards, "ref"),
          refsOf(body.spec.skillCards, "ref")
        )
      : undefined;
    const collections = same
      ? toggled(
          refsOf(before?.spec.skillCollections, "ref"),
          refsOf(body.spec.skillCollections, "ref")
        )
      : undefined;
    const cardsSame =
      same &&
      stable(refsOf(before?.spec.skillCards, "ref")) ===
        stable(refsOf(body.spec.skillCards, "ref"));
    const collectionsSame =
      same &&
      stable(refsOf(before?.spec.skillCollections, "ref")) ===
        stable(refsOf(body.spec.skillCollections, "ref"));

    // An association of a Skill being saved: part of that save.
    if (
      cards != null &&
      collectionsSame &&
      recording("skills") != null &&
      skillWrite(cards.ref) != null
    ) {
      toggleAgentSkill(cards.ref, name, cards.added);
      return res(ctx.status(204));
    }
    const target = pick([
      ...(collections != null && cardsSame
        ? [{ group: "skillCollections" as const, op: "setAgents" }]
        : []),
      { group: "agents", op: "update" },
    ]);
    if (target == null) return undefined;
    if (target.op === "setAgents" && collections != null) {
      const outcome = await fanOut(
        "skillCollections",
        "setAgents",
        "agents",
        collections.ref,
        () =>
          currentGraph().servedOrder.agents.filter((agent) =>
            refsOf(
              served("agents", agent)?.spec.skillCollections,
              "ref"
            ).includes(collections.ref)
          ),
        name,
        collections.added,
        (members) => ({
          collectionId: collections.ref,
          agents: members.map((id) => ({ id })),
        })
      );
      return respond(outcome, res, ctx, noContent(res, ctx));
    }
    const payload = {
      id: name,
      ...toAgentRequestOf(
        body as unknown as ProposedAgentResource,
        nameOf("agents", name, body)
      ),
    };
    log("agents", "update", payload);
    return respond(
      await answer("agents", "update", payload),
      res,
      ctx,
      noContent(res, ctx)
    );
  });

// ------------------------------------------------- Hub entities' skills

const skillsOf = (body: AttachedSkillsRequest) =>
  (body?.skills ?? []).map(({ name }) => ({ id: name }));

const attachedHandlers = (): RestHandler[] => {
  const route = (
    path: string,
    op: string,
    payloadOf: (req: RestRequest, body: AttachedSkillsRequest) => unknown
  ) =>
    handler("put", path, async (req, res, ctx) => {
      if (recording("skillAssociations") == null) return undefined;
      const payload = payloadOf(req, await bodyOf<AttachedSkillsRequest>(req));
      log("skillAssociations", op, payload);
      return respond(
        await answer("skillAssociations", op, payload),
        res,
        ctx,
        noContent(res, ctx)
      );
    });
  return [
    route(P.archetypeSkills, "archetype", (req, body) => ({
      archetypeId: Number(req.params.id),
      skills: skillsOf(body),
    })),
    route(P.targetProfileSkills, "targetProfile", (req, body) => ({
      archetypeId: Number(req.params.id),
      targetProfileId: Number(req.params.profile),
      skills: skillsOf(body),
    })),
    route(P.applicationSkills, "application", (req, body) => ({
      applicationId: Number(req.params.id),
      skills: skillsOf(body),
    })),
  ];
};

// ------------------------------------------------------------- the routes

/** Every Hub write of the configuration plane. */
export const configWriteHandlers = (): RestHandler[] => {
  const [skillCreate, skillUpdate, skillDelete] = crudHandlers({
    group: "skills",
    kind: "skills",
    path: H.skills,
    created: (body) => toSkillRequestOf(body as unknown as Crd.SkillCard),
    updated: (body) => toSkillRequestOf(body as unknown as Crd.SkillCard),
    encode: (body, reply) =>
      asHub(
        fromSkill({ ...toSkill(body as unknown as Crd.SkillCard), ...reply })
      ),
    afterWrite: openSkillWrite,
  });
  const [collectionCreate, , collectionDelete] = crudHandlers({
    group: "skillCollections",
    kind: "skillCollections",
    path: H.skillCollections,
    created: (body) =>
      toSkillCollectionRequestOf(
        body as unknown as ProposedSkillCollection,
        toDisplayName(body.metadata as Crd.ObjectMeta, body.spec)
      ),
    updated: () => undefined,
    encode: (body, reply) =>
      asHub(
        fromSkillCollection({
          ...toSkillCollection(body as unknown as ProposedSkillCollection),
          ...reply,
        })
      ),
  });
  const agents = crudHandlers({
    group: "agents",
    kind: "agents",
    path: H.agents,
    created: (body) =>
      toAgentRequestOf(
        body as unknown as ProposedAgentResource,
        toDisplayName(body.metadata as Crd.ObjectMeta, body.spec)
      ),
    updated: () => undefined,
    encode: (body, reply) =>
      asHub(
        fromAgent({
          ...toAgent(body as unknown as ProposedAgentResource),
          ...reply,
        })
      ),
  });
  const models = crudHandlers({
    group: "models",
    kind: "gateways",
    path: H.gateways,
    created: (body) =>
      toModelRequestOf(
        body as unknown as ProposedGateway,
        toDisplayName(body.metadata as Crd.ObjectMeta, body.spec)
      ),
    updated: (body, name) =>
      toModelRequestOf(
        body as unknown as ProposedGateway,
        nameOf("gateways", name, body)
      ),
    encode: (body, reply) =>
      asHub(
        fromModel({ ...toModel(body as unknown as ProposedGateway), ...reply })
      ),
  });
  const providers = crudHandlers({
    group: "providers",
    kind: "providers",
    path: P.providers,
    created: (body) => toProviderRequestOf(body as unknown as ProviderResource),
    updated: (body) => toProviderRequestOf(body as unknown as ProviderResource),
    encode: (body, reply) =>
      asHub(
        fromProvider({
          ...toProvider(body as unknown as ProviderResource),
          ...reply,
        })
      ),
  });
  return [
    skillCreate,
    skillUpdate,
    skillDelete,
    ...attachmentHandlers(),
    collectionCreate,
    collectionPut(),
    collectionDelete,
    agents[0],
    agentPut(),
    agents[2],
    ...models,
    handler("put", P.defaultGateway, async (req, res, ctx) => {
      if (recording("models") == null) return undefined;
      const id = await bodyOf<string>(req);
      log("models", "setDefault", id);
      return respond(
        await answer("models", "setDefault", id),
        res,
        ctx,
        noContent(res, ctx)
      );
    }),
    ...providers,
    ...attachedHandlers(),
  ];
};

/** The operations of each configuration write group, for its log. */
export const CONFIG_OPERATIONS: Record<ConfigWriteGroup, string[]> = {
  skills: ["create", "update", "delete", "setCollections"],
  skillCollections: ["create", "update", "delete", "setAgents"],
  skillAssociations: ["archetype", "targetProfile", "application"],
  models: ["create", "update", "delete", "setDefault"],
  providers: ["create", "update", "delete"],
  agents: ["create", "update", "delete"],
};

/** Records the writes of a configuration group from now on. */
export const recordConfigWrites = (
  group: ConfigWriteGroup,
  expected: Record<string, unknown>
) => {
  const log = Object.fromEntries(
    CONFIG_OPERATIONS[group].map((op) => [op, [] as unknown[]])
  );
  currentGraph().recorded.set(group, { expected, log });
  return log;
};

export { KINDS };
