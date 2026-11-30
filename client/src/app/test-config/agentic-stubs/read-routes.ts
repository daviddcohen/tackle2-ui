/**
 * Where each read group is served and how its fixture goes on the wire. The
 * only part of the reads that knows paths, query parameters, status codes,
 * headers and wire shapes.
 */
import type { DefaultBodyType, RestContext, RestRequest } from "msw";

import type {
  Agent,
  AgentTestRun,
  ApplicationMigrationMap,
  AvailableModel,
  EntityId,
  MigrationPlan,
  ModelProjection,
  PlanRun,
  Provider,
  ResolvePlanSkillsRequest,
  ResolvePlanSkillsResponse,
  Skill,
  SkillCollection,
  SkillPlansResponse,
  StageAgentRun,
} from "@app/agentic";
import type { AgentRun } from "@app/api/agentic/contract";
import { AGENTIC_ENDPOINTS as E } from "@app/api/rest/agentic";

import type { CollectionRead, LogFixture, TranscriptFixture } from "./fixtures";
import type { Res } from "./replies";

/** The domain data each read group serves, and what each request asks. */
export interface AgenticReads {
  /** Skills: the list and each Skill by id. */
  skills: { data: Skill[]; request: CollectionRead };
  /** The plans that resolve a Skill. */
  skillPlans: { data: SkillPlansResponse; request: { skillId: EntityId } };
  skillCollections: { data: SkillCollection[]; request: CollectionRead };
  models: { data: ModelProjection[]; request: CollectionRead };
  providers: { data: Provider[]; request: CollectionRead };
  /** The models a provider offers. */
  availableModels: {
    data: AvailableModel[];
    request: { providerId: EntityId };
  };
  agents: { data: Agent[]; request: CollectionRead };
  /** Agent test runs, filtered by the agent asked for. */
  agentTestRuns: { data: AgentTestRun[]; request: { agentId?: EntityId } };
  plans: { data: MigrationPlan[]; request: CollectionRead };
  /** The skill resolution of a plan draft. */
  planSkillsResolve: {
    data: ResolvePlanSkillsResponse;
    request: ResolvePlanSkillsRequest;
  };
  /** Plan runs, filtered by the plan asked for. */
  planRuns: {
    data: PlanRun[];
    request: CollectionRead & { planId?: EntityId };
  };
  /**
   * The agent runs of a plan run, filtered by the run asked for. On the Hub
   * the client composes this from the workflow run and one AgentRun read per
   * stage: see "Transport changes" in `index.ts`.
   */
  stageAgentRuns: { data: StageAgentRun[]; request: { runId: EntityId } };
  /** The AgentRun resource of an agent run. */
  agentRunResources: { data: AgentRun; request: { name: string } };
  agentRunTranscripts: {
    data: TranscriptFixture;
    request: { name: string; offset: number };
  };
  /** By container; a container without a log answers 404. */
  agentRunLogs: {
    data: Record<string, LogFixture>;
    request: { name: string; container: string; offset: number };
  };
  /**
   * By application id, filtered by the applications asked for. On the Hub
   * the client composes this from several resources: see "Transport
   * changes" in `index.ts`.
   */
  applicationMigrations: {
    data: ApplicationMigrationMap;
    request: { applicationIds: number[] };
  };
}

export type AgenticReadGroup = keyof AgenticReads;

/** One read endpoint: where it is, what it asks, how its data is sent. */
export interface ReadRoute<Data, Request> {
  method: "get" | "post";
  path: string;
  request: (req: RestRequest) => Promise<Request>;
  // Method syntax, so a route of any group can be served as a route of all.
  send(
    data: Data,
    request: Request,
    res: Res,
    ctx: RestContext
  ): ReturnType<Res>;
}

export type ReadRoutes = {
  [Group in AgenticReadGroup]: ReadRoute<
    AgenticReads[Group]["data"],
    AgenticReads[Group]["request"]
  >[];
};

const numberParam = (value: string | null) =>
  value == null || value === "" ? 0 : Number(value);

/** UTF-8 length of a character, the unit of log offsets. */
const utf8Width = (codePoint: number) =>
  codePoint < 0x80 ? 1 : codePoint < 0x800 ? 2 : codePoint < 0x10000 ? 3 : 4;

const utf8Length = (text: string) =>
  [...text].reduce(
    (bytes, char) => bytes + utf8Width(char.codePointAt(0) ?? 0),
    0
  );

/** The text after its first `bytes` UTF-8 bytes. */
const afterUtf8Bytes = (text: string, bytes: number) => {
  let skipped = 0;
  let index = 0;
  for (const char of text) {
    if (skipped >= bytes) break;
    skipped += utf8Width(char.codePointAt(0) ?? 0);
    index += char.length;
  }
  return text.slice(index);
};

const json = (
  data: DefaultBodyType,
  _request: unknown,
  res: Res,
  ctx: RestContext
) => res(ctx.json(data));

/** The read by id of a collection: 404 when the collection lacks the id. */
const byIdRoute = <Item extends { id: EntityId }>(
  path: string
): ReadRoute<Item[], CollectionRead> => ({
  method: "get",
  path: `${path}/:id`,
  request: async (req) => ({ id: String(req.params.id) }),
  send: (data, { id }, res, ctx) => {
    const item = data.find((entry) => String(entry.id) === id);
    return item == null ? res(ctx.status(404)) : res(ctx.json(item));
  },
});

/** The list and by-id reads of a collection. */
const collectionRoutes = <Item extends { id: EntityId }>(
  path: string
): ReadRoute<Item[], CollectionRead>[] => [
  { method: "get", path, request: async () => ({}), send: json },
  byIdRoute<Item>(path),
];

export const readRoutes: ReadRoutes = {
  skills: collectionRoutes(E.skills),
  skillPlans: [
    {
      method: "get",
      path: `${E.skills}/:id/plans`,
      request: async (req) => ({ skillId: String(req.params.id) }),
      send: json,
    },
  ],
  skillCollections: collectionRoutes(E.skillCollections),
  models: collectionRoutes(E.models),
  providers: collectionRoutes(E.providers),
  availableModels: [
    {
      method: "get",
      path: `${E.providers}/:id/available-models`,
      request: async (req) => ({ providerId: String(req.params.id) }),
      send: json,
    },
  ],
  agents: collectionRoutes(E.agents),
  agentTestRuns: [
    {
      method: "get",
      path: E.agentRuns,
      request: async (req) => {
        const agentId = req.url.searchParams.get("agentId");
        return agentId != null ? { agentId } : {};
      },
      send: (data, { agentId }, res, ctx) =>
        res(
          ctx.json(
            agentId == null
              ? data
              : data.filter((run) => String(run.agent?.id) === agentId)
          )
        ),
    },
  ],
  plans: collectionRoutes(E.plans),
  planSkillsResolve: [
    {
      method: "post",
      path: E.planSkillsResolve,
      request: (req) => req.json<ResolvePlanSkillsRequest>(),
      send: json,
    },
  ],
  planRuns: [
    {
      method: "get",
      path: E.planRuns,
      request: async (req) => {
        const planId = req.url.searchParams.get("planId");
        return planId != null ? { planId } : {};
      },
      send: (data, { planId }, res, ctx) =>
        res(
          ctx.json(
            planId == null
              ? data
              : data.filter((run) => String(run.planId) === planId)
          )
        ),
    },
    byIdRoute<PlanRun>(E.planRuns),
  ],
  stageAgentRuns: [
    {
      method: "get",
      path: `${E.planRuns}/:id/agent-runs`,
      request: async (req) => ({ runId: String(req.params.id) }),
      send: (data, { runId }, res, ctx) =>
        res(ctx.json(data.filter((run) => String(run.runId) === runId))),
    },
  ],
  agentRunResources: [
    {
      method: "get",
      path: `${E.agentRuns}/:name`,
      request: async (req) => ({ name: String(req.params.name) }),
      send: json,
    },
  ],
  agentRunTranscripts: [
    {
      method: "get",
      path: `${E.agentRuns}/:name/transcript`,
      request: async (req) => ({
        name: String(req.params.name),
        offset: numberParam(req.url.searchParams.get("offset")),
      }),
      send: (
        { status, skipReason, lines = [], partial },
        { offset },
        res,
        ctx
      ) =>
        res(
          // The hub answers "no recording" with a 404.
          ctx.status(status === "none" ? 404 : 200),
          ctx.set({
            "Content-Type": "application/x-ndjson",
            "X-Transcript-Status": status,
            ...(skipReason != null
              ? { "X-Transcript-Skip-Reason": skipReason }
              : {}),
          }),
          ctx.body(
            lines
              .slice(offset)
              .map((line) => `${line}\n`)
              .join("") + (offset <= lines.length ? (partial ?? "") : "")
          )
        ),
    },
  ],
  agentRunLogs: [
    {
      method: "get",
      path: `${E.agentRuns}/:name/logs`,
      request: async (req) => ({
        name: String(req.params.name),
        container: req.url.searchParams.get("container") ?? "",
        offset: numberParam(req.url.searchParams.get("offset")),
      }),
      send: (data, { container, offset }, res, ctx) => {
        const log = data[container];
        if (log == null) return res(ctx.status(404));
        const size = utf8Length(log.text);
        return res(
          ctx.json({
            container,
            source: log.source ?? "live",
            offset,
            nextOffset: Math.max(offset, size),
            text: offset < size ? afterUtf8Bytes(log.text, offset) : "",
            complete: log.complete ?? false,
          })
        );
      },
    },
  ],
  applicationMigrations: [
    {
      method: "get",
      path: E.applicationMigrations,
      request: async (req) => ({
        applicationIds: (req.url.searchParams.get("applicationIds") ?? "")
          .split(",")
          .filter((value) => value !== "")
          .map(Number),
      }),
      send: (data, { applicationIds }, res, ctx) =>
        res(
          ctx.json(
            Object.fromEntries(
              Object.entries(data).filter(([id]) =>
                applicationIds.includes(Number(id))
              )
            )
          )
        ),
    },
  ],
};
