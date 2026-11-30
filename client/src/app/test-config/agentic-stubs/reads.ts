import type { SetupServer } from "msw/node";

import {
  type ConfigReadGroup,
  isConfigReadGroup,
  pushPending,
  pushReply,
} from "./config-graph";
import { configHandlers } from "./config-handlers";
import { betweenTests, hold } from "./held";
import {
  type AgenticReadGroup,
  type AgenticReads,
  type ExecutionReadGroup,
  readRoutes,
} from "./read-routes";
import {
  AgenticError,
  type AgenticReply,
  agenticError,
  failure,
  handler,
  resolveReply,
} from "./replies";

export type AgenticFixtures = {
  [Group in AgenticReadGroup]?: AgenticReply<
    AgenticReads[Group]["data"],
    AgenticReads[Group]["request"]
  >;
};

type GroupReply<Group extends AgenticReadGroup> = AgenticReply<
  AgenticReads[Group]["data"],
  AgenticReads[Group]["request"]
>;

const serveGroup = <Group extends ExecutionReadGroup>(
  group: Group,
  reply: GroupReply<Group>
) =>
  readRoutes[group].map((route) =>
    handler(route.method, route.path, async (req, res, ctx) => {
      const request = await route.request(req);
      const data = await resolveReply(reply, request);
      return data instanceof AgenticError
        ? failure(res, ctx, data)
        : route.send(data, request, res, ctx);
    })
  );

/**
 * Serves `reply` for the group's reads: an execution-plane group through
 * its routes, a configuration group through the fixture graph.
 */
const serve = <Group extends AgenticReadGroup>(
  group: Group,
  reply: GroupReply<Group>
) => {
  if (isConfigReadGroup(group)) {
    pushReply(
      group as ConfigReadGroup,
      reply as unknown as GroupReply<ConfigReadGroup>
    );
    return [];
  }
  return serveGroup(
    group as ExecutionReadGroup,
    reply as GroupReply<ExecutionReadGroup>
  );
};

/** Serves the reads of each group in `fixtures`. */
export const stubAgentic = (server: SetupServer, fixtures: AgenticFixtures) => {
  const groups = Object.keys(fixtures) as AgenticReadGroup[];
  const handlers = groups.flatMap((group) => {
    const reply = fixtures[group] as GroupReply<typeof group> | undefined;
    return reply === undefined ? [] : serve(group, reply);
  });
  server.use(
    ...handlers,
    ...(groups.some(isConfigReadGroup) ? configHandlers() : [])
  );
};

/** Fails every read of `group` with `status` (and `message` when given). */
export const stubAgenticError = (
  server: SetupServer,
  group: AgenticReadGroup,
  status: number,
  message?: string
) =>
  server.use(
    ...serve(group, agenticError(status, message)),
    ...(isConfigReadGroup(group) ? configHandlers() : [])
  );

/**
 * Holds every read of `group` until the returned function is called; the
 * reads then get what the group's earlier stub serves. Reads still held when
 * a test ends are answered there and then with a 503, so none outlives it.
 */
export const stubAgenticPending = (
  server: SetupServer,
  group: AgenticReadGroup
) => {
  const { released, release } = hold();
  if (isConfigReadGroup(group)) {
    pushPending(group, released);
    server.use(...configHandlers());
    return release;
  }
  server.use(
    ...readRoutes[group as ExecutionReadGroup].map((route) =>
      handler(route.method, route.path, async (_req, res, ctx) => {
        await released;
        // A response here ends the request; none passes it to the next stub.
        return betweenTests() ? res(ctx.status(503)) : undefined;
      })
    )
  );
  return release;
};
