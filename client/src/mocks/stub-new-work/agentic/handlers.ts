/**
 * MSW handlers for the agentic mock. The configuration plane is served as
 * Hub resources (`crd/config-codec.ts`) and proposed routes
 * (`proposed-handlers.ts`); `agenticHandlers` puts them together by stub
 * group. This file keeps the prototype API (`/hub/prototype/agentic/*`),
 * the execution plane, until it moves to the Hub.
 *
 * The prototype handlers only translate HTTP to the mock server modules (`catalog.ts`,
 * `execution.ts`) and back, with REST semantics:
 * - the URL id identifies the resource (a body id is ignored);
 * - 201 + entity on create, 204 on update and delete (as the Hub does);
 * - 400 invalid payload, 404 unknown id, 409 conflict, with `{ message }`.
 *
 * Every GET goes through `read()`, which applies the mock world
 * (`mock-world.ts`) the same way everywhere: `apiError` answers 503, `loading`
 * delays 10 s, and the `initial` scenario hides fixture entities (lists are
 * empty, fixture ids are 404). A POST that only computes a preview goes
 * through `query()`, which applies `apiError` and `loading` the same way.
 */
import {
  DefaultBodyType,
  PathParams,
  ResponseComposition,
  RestContext,
  RestHandler,
  RestRequest,
  rest,
} from "msw";

import { EntityId } from "@app/agentic";
import { AGENTIC_ENDPOINTS } from "@app/api/rest/agentic";

import * as catalog from "./catalog";
import { configResourceHandlers } from "./crd/config-codec";
import { EntityKind, MockHttpError, isSeeded } from "./db";
import * as execution from "./execution";
import { getMockWorld } from "./mock-world";
import * as observability from "./observability";
import proposedHandlers from "./proposed-handlers";

const {
  agentRuns: AGENT_RUNS,
  plans: PLANS,
  planSkillsResolve: PLAN_SKILLS_RESOLVE,
  archetypes: ARCHETYPES,
  planRuns: PLAN_RUNS,
  applicationMigrations: APPLICATION_MIGRATIONS,
} = AGENTIC_ENDPOINTS;

type Req = RestRequest<DefaultBodyType, PathParams>;
type Res = ResponseComposition<DefaultBodyType>;

interface Reply {
  status?: number;
  body?: unknown;
}

const LOADING_DELAY_MS = 10000;

const param = (req: Req, name: string): EntityId => String(req.params[name]);

const readJson = async (req: Req): Promise<unknown> => {
  try {
    return await req.json();
  } catch {
    throw new MockHttpError(400, "The request body must be valid JSON.");
  }
};

const respond = (res: Res, ctx: RestContext, reply: Reply, delay = 0) =>
  res(
    ...[
      ...(delay > 0 ? [ctx.delay(delay)] : []),
      ctx.status(reply.status ?? (reply.body === undefined ? 204 : 200)),
      ...(reply.body !== undefined ? [ctx.json(reply.body)] : []),
    ]
  );

const fail = (res: Res, ctx: RestContext, error: unknown) => {
  if (error instanceof MockHttpError) {
    return res(ctx.status(error.status), ctx.json({ message: error.message }));
  }
  throw error;
};

/** A write: errors become `{ message }` responses. */
const write =
  (handler: (req: Req) => Promise<Reply> | Reply) =>
  async (req: Req, res: Res, ctx: RestContext) => {
    try {
      return respond(res, ctx, await handler(req));
    } catch (error) {
      return fail(res, ctx, error);
    }
  };

interface ReadOptions {
  /** In the `initial` scenario, hide fixture entities of this kind. */
  kind?: EntityKind;
}

/** A read with the mock world applied. */
const read =
  (handler: (req: Req) => unknown, options: ReadOptions = {}) =>
  async (req: Req, res: Res, ctx: RestContext) => {
    const world = getMockWorld();
    if (world.apiError) {
      return res(
        ctx.status(503),
        ctx.json({ message: "The prototype API dependency is unavailable." })
      );
    }
    try {
      let body = handler(req);
      if (world.scenario === "initial" && options.kind != null) {
        const kind = options.kind;
        if (Array.isArray(body)) {
          body = body.filter(
            (item: { id: EntityId }) => !isSeeded(kind, item.id)
          );
        } else if (
          body != null &&
          typeof body === "object" &&
          "id" in body &&
          isSeeded(kind, String((body as { id: unknown }).id))
        ) {
          throw new MockHttpError(404, "Not found.");
        }
      }
      return respond(
        res,
        ctx,
        { status: 200, body },
        world.loading ? LOADING_DELAY_MS : 0
      );
    } catch (error) {
      return fail(res, ctx, error);
    }
  };

/**
 * A POST that only reads (it computes a preview and changes nothing): the
 * world applies as in `read()`, so `apiError` answers 503 and `loading`
 * delays 10 s. `initial` hides nothing here, on purpose: the preview is the
 * same resolution as a saved plan's, which `initial` does not filter
 * either. Hub archetypes and target profiles are not scenario-aware,
 * so in `initial` a preview with target profiles still resolves the fixture
 * skills associated with them and their archetypes, as a plan those profiles
 * use does; those skills are hidden from `GET /skills` and their pages are
 * 404.
 */
const query =
  (handler: (req: Req) => Promise<unknown>) =>
  async (req: Req, res: Res, ctx: RestContext) => {
    const world = getMockWorld();
    if (world.apiError) {
      return res(
        ctx.status(503),
        ctx.json({ message: "The prototype API dependency is unavailable." })
      );
    }
    try {
      return respond(
        res,
        ctx,
        { status: 200, body: await handler(req) },
        world.loading ? LOADING_DELAY_MS : 0
      );
    } catch (error) {
      return fail(res, ctx, error);
    }
  };

/** The prototype routes (the execution plane), until each moves to the Hub. */
const prototypeHandlers = [
  // Agent test runs
  rest.get(
    AGENT_RUNS,
    read(
      (req) => catalog.listAgentTestRuns(req.url.searchParams.get("agentId")),
      { kind: "agentTestRuns" }
    )
  ),
  rest.post(
    AGENT_RUNS,
    write(async (req) => ({
      status: 202,
      body: catalog.startAgentTestRun(await readJson(req)),
    }))
  ),

  // Plans
  rest.get(
    PLANS,
    read(() => catalog.listPlans(), { kind: "plans" })
  ),
  rest.post(
    PLAN_SKILLS_RESOLVE,
    query(async (req) => catalog.resolvePlanSkills(await readJson(req)))
  ),
  rest.get(
    `${PLANS}/:id`,
    read((req) => catalog.getPlan(param(req, "id")), { kind: "plans" })
  ),
  rest.post(
    PLANS,
    write(async (req) => ({
      status: 201,
      body: catalog.createPlan(await readJson(req)),
    }))
  ),
  rest.put(
    `${PLANS}/:id`,
    write(async (req) => {
      catalog.updatePlan(param(req, "id"), await readJson(req));
      return {};
    })
  ),
  rest.delete(
    `${PLANS}/:id`,
    write((req) => {
      catalog.deletePlan(param(req, "id"));
      return {};
    })
  ),

  rest.put(
    `${ARCHETYPES}/:archetypeId/target-profiles/:profileId/plan`,
    write(async (req) => {
      catalog.assignPlanToTargetProfile(
        Number(req.params.archetypeId),
        Number(req.params.profileId),
        await readJson(req)
      );
      return {};
    })
  ),

  // Plan runs
  rest.get(
    PLAN_RUNS,
    read((req) => execution.listPlanRuns(req.url.searchParams.get("planId")))
  ),
  rest.get(
    `${PLAN_RUNS}/:runId`,
    read((req) => execution.getPlanRun(param(req, "runId")))
  ),
  rest.post(
    `${PLAN_RUNS}/:runId/stages/:stageId/approve`,
    write((req) => ({
      body: execution.approveStage(param(req, "runId"), param(req, "stageId")),
    }))
  ),

  // Run observability (the AgentRun behind each started stage)
  rest.get(
    `${PLAN_RUNS}/:runId/agent-runs`,
    read((req) => observability.listPlanRunAgentRuns(param(req, "runId")))
  ),
  rest.get(
    `${AGENT_RUNS}/:name`,
    read((req) => observability.getAgentRunResource(param(req, "name")))
  ),
  rest.get(`${AGENT_RUNS}/:name/transcript`, async (req, res, ctx) => {
    // NDJSON and headers, as the hub serves a recorded transcript; the
    // world applies as in `read()`.
    const world = getMockWorld();
    if (world.apiError) {
      return res(
        ctx.status(503),
        ctx.json({ message: "The prototype API dependency is unavailable." })
      );
    }
    try {
      const reply = observability.getAgentRunTranscript(
        param(req, "name"),
        req.url.searchParams.get("offset")
      );
      return res(
        ...(world.loading ? [ctx.delay(LOADING_DELAY_MS)] : []),
        ctx.status(reply.httpStatus),
        ctx.set({
          "Content-Type": "application/x-ndjson",
          "X-Transcript-Status": reply.status,
          ...(reply.skipReason != null
            ? { "X-Transcript-Skip-Reason": reply.skipReason }
            : {}),
        }),
        ctx.body(reply.ndjson)
      );
    } catch (error) {
      return fail(res, ctx, error);
    }
  }),
  rest.get(
    `${AGENT_RUNS}/:name/logs`,
    read((req) =>
      observability.getAgentRunLog(
        param(req, "name"),
        req.url.searchParams.get("container"),
        req.url.searchParams.get("offset")
      )
    )
  ),

  // Application migrations
  rest.get(
    APPLICATION_MIGRATIONS,
    read((req) =>
      execution.getApplicationMigrations(
        (req.url.searchParams.get("applicationIds") ?? "")
          .split(",")
          .filter((value) => value.trim() !== "")
          .map(Number)
          .filter(Number.isFinite)
      )
    )
  ),
  rest.post(
    APPLICATION_MIGRATIONS,
    write(async (req) => ({
      status: 202,
      body: execution.startApplicationMigrations(await readJson(req)),
    }))
  ),
  rest.post(
    `${APPLICATION_MIGRATIONS}/:id/requests/current`,
    write(async (req) => {
      const applicationId = Number(req.params.id);
      if (!Number.isFinite(applicationId)) {
        throw new MockHttpError(404, "Application migration not found.");
      }
      return {
        body: execution.resolveApplicationRequest(
          applicationId,
          await readJson(req)
        ),
      };
    })
  ),
];

/**
 * The agentic mock by stub group, in the order MSW tries them:
 * - `proposed` (`agentic-proposed`): what no Hub serves, the proposed
 *   configuration routes (`proposed-handlers.ts`) and the prototype routes.
 * - `hub` (`agentic`): the configuration routes the Hub serves
 *   (`crd/config-codec.ts`), accepting proposed fields while `proposed` is on.
 */
export const agenticHandlers = ({
  hub,
  proposed,
}: {
  hub: boolean;
  proposed: boolean;
}): RestHandler[] => [
  ...(proposed ? [...proposedHandlers, ...prototypeHandlers] : []),
  ...(hub ? configResourceHandlers({ proposed }) : []),
];

/** Every agentic route, as `MOCK=stub` serves them. */
export default agenticHandlers({ hub: true, proposed: true });
