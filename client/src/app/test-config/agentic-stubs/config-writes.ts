/**
 * The Hub writes of the configuration plane, decoded back into the domain
 * payloads the app passed to the REST functions (what `recordAgenticWrites`
 * logs), through the inverse adapters. Each operation is one request; an
 * update keeps the display name the app last read (the fixture graph's
 * served objects) unless it proposes one.
 */
import type { PathParams } from "msw";
import { type HttpHandler, HttpResponse } from "msw/http";

import {
  toAgent,
  toDisplayName,
  toModel,
  toProvider,
  toSkill,
  toSkillCollection,
} from "@app/agentic/adapters";
import type * as Crd from "@app/api/agentic/contract";
import type {
  AttachedSkillsRequest,
  ProposedAgentResource,
  ProposedGateway,
  ProposedSkillCollection,
  ProviderResource,
  SkillAttachmentsPatch,
} from "@app/api/agentic/proposed";
import {
  HUB_AGENTIC_PATHS as H,
  PROPOSED_AGENTIC_PATHS as P,
} from "@app/api/rest/agentic/paths";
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
} from "@mocks/stub-new-work/agentic/crd/inverse";

import { KINDS } from "./config-reads";
import {
  type ConfigKind,
  type ConfigWriteGroup,
  type HubObject,
  currentGraph,
} from "./fixture-graph";
import {
  AgenticError,
  defaultReply,
  failure,
  handler,
  resolveReply,
} from "./replies";
import { reportUnexpected } from "./unexpected";

type Outcome =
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

export const respond = (outcome: Outcome, ok: (body: unknown) => Response) => {
  switch (outcome.kind) {
    case "unexpected":
      return HttpResponse.json(
        { error: `Unexpected agentic write ${outcome.name}` },
        { status: 500 }
      );
    case "error":
      return failure(outcome.error);
    default:
      return ok(outcome.body);
  }
};

export const noContent = () => new HttpResponse(null, { status: 204 });

export const bodyOf = async <T>(request: Request): Promise<T> => {
  const text = await request.text();
  return (text === "" ? undefined : JSON.parse(text)) as T;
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
}

const crudHandlers = ({
  group,
  kind,
  path,
  created,
  updated,
  encode,
}: Crud): HttpHandler[] => [
  handler("post", path, async ({ request }) => {
    if (recording(group) == null) return undefined;
    const body = await bodyOf<HubObject>(request);
    const payload = created(body);
    log(group, "create", payload);
    const outcome = await answer(group, "create", payload);
    return respond(outcome, (reply) => {
      const object =
        reply != null && typeof reply === "object" ? encode(body, reply) : body;
      const name = object.metadata.name ?? "";
      currentGraph().created[kind].set(name, object);
      return HttpResponse.json(object, { status: 201 });
    });
  }),
  handler("put", `${path}/:name`, async ({ params, request }) => {
    if (recording(group) == null) return undefined;
    const name = String(params.name);
    const body = await bodyOf<HubObject>(request);
    const payload = { id: name, ...(updated(body, name) as object) };
    log(group, "update", payload);
    return respond(await answer(group, "update", payload), noContent);
  }),
  handler("delete", `${path}/:name`, async ({ params }) => {
    if (recording(group) == null) return undefined;
    const name = String(params.name);
    log(group, "delete", name);
    return respond(await answer(group, "delete", name), noContent);
  }),
];

const asHub = (object: object) => object as unknown as HubObject;

// ------------------------------------------------- Hub entities' skills

const skillsOf = (body: AttachedSkillsRequest) =>
  (body?.skills ?? []).map(({ name }) => ({ id: name }));

const attachedHandlers = (): HttpHandler[] => {
  const route = (
    path: string,
    op: string,
    payloadOf: (params: PathParams, body: AttachedSkillsRequest) => unknown
  ) =>
    handler("put", path, async ({ params, request }) => {
      if (recording("skillAssociations") == null) return undefined;
      const payload = payloadOf(
        params,
        await bodyOf<AttachedSkillsRequest>(request)
      );
      log("skillAssociations", op, payload);
      return respond(await answer("skillAssociations", op, payload), noContent);
    });
  return [
    // One skill's attachments, changed from the skill: only the changes.
    handler("patch", P.skillCardAttachments, async ({ params, request }) => {
      if (recording("skillAssociations") == null) return undefined;
      const body = await bodyOf<SkillAttachmentsPatch>(request);
      const payload = {
        skillId: String(params.name),
        add: body?.add ?? [],
        remove: body?.remove ?? [],
      };
      log("skillAssociations", "skill", payload);
      return respond(
        await answer("skillAssociations", "skill", payload),
        noContent
      );
    }),
    route(P.archetypeSkills, "archetype", (params, body) => ({
      archetypeId: Number(params.id),
      skills: skillsOf(body),
    })),
    route(P.targetProfileSkills, "targetProfile", (params, body) => ({
      archetypeId: Number(params.id),
      targetProfileId: Number(params.profile),
      skills: skillsOf(body),
    })),
    route(P.applicationSkills, "application", (params, body) => ({
      applicationId: Number(params.id),
      skills: skillsOf(body),
    })),
  ];
};

// ------------------------------------------------------------- the routes

/** Every Hub write of the configuration plane. */
export const configWriteHandlers = (): HttpHandler[] => {
  const skills = crudHandlers({
    group: "skills",
    kind: "skills",
    path: H.skills,
    created: (body) => toSkillRequestOf(body as unknown as Crd.SkillCard),
    updated: (body) => toSkillRequestOf(body as unknown as Crd.SkillCard),
    encode: (body, reply) =>
      asHub(
        fromSkill({ ...toSkill(body as unknown as Crd.SkillCard), ...reply })
      ),
  });
  const collections = crudHandlers({
    group: "skillCollections",
    kind: "skillCollections",
    path: H.skillCollections,
    created: (body) =>
      toSkillCollectionRequestOf(
        body as unknown as ProposedSkillCollection,
        toDisplayName(body.metadata as Crd.ObjectMeta, body.spec)
      ),
    updated: (body, name) =>
      toSkillCollectionRequestOf(
        body as unknown as ProposedSkillCollection,
        nameOf("skillCollections", name, body)
      ),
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
    updated: (body, name) =>
      toAgentRequestOf(
        body as unknown as ProposedAgentResource,
        nameOf("agents", name, body)
      ),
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
    ...skills,
    ...collections,
    ...agents,
    ...models,
    handler("put", P.defaultGateway, async ({ request }) => {
      if (recording("models") == null) return undefined;
      const id = await bodyOf<string>(request);
      log("models", "setDefault", id);
      return respond(await answer("models", "setDefault", id), noContent);
    }),
    ...providers,
    ...attachedHandlers(),
  ];
};

/** The operations of each configuration write group, for its log. */
const CONFIG_OPERATIONS: Record<ConfigWriteGroup, string[]> = {
  skills: ["create", "update", "delete"],
  skillCollections: ["create", "update", "delete"],
  skillAssociations: ["archetype", "targetProfile", "application", "skill"],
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
