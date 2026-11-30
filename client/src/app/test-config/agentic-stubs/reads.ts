import type { SetupServer } from "msw/node";

import {
  type AgenticReadGroup,
  type AgenticReads,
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

const serveGroup = <Group extends AgenticReadGroup>(
  group: Group,
  reply: AgenticReply<
    AgenticReads[Group]["data"],
    AgenticReads[Group]["request"]
  >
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

const serveFixture = <Group extends AgenticReadGroup>(
  fixtures: AgenticFixtures,
  group: Group
) => {
  const reply = fixtures[group];
  return reply === undefined ? [] : serveGroup(group, reply);
};

/** Serves the reads of each group in `fixtures`. */
export const stubAgentic = (server: SetupServer, fixtures: AgenticFixtures) =>
  server.use(
    ...(Object.keys(fixtures) as AgenticReadGroup[]).flatMap((group) =>
      serveFixture(fixtures, group)
    )
  );

/** Fails every read of `group` with `status` (and `message` when given). */
export const stubAgenticError = (
  server: SetupServer,
  group: AgenticReadGroup,
  status: number,
  message?: string
) => server.use(...serveGroup(group, agenticError(status, message)));

/** Reads held by `stubAgenticPending`, answered after each test. */
const held = new Set<() => void>();
let isBetweenTests = false;

if (typeof afterEach === "function") {
  afterEach(() => {
    isBetweenTests = true;
    held.forEach((release) => release());
    held.clear();
  });
  beforeEach(() => {
    isBetweenTests = false;
  });
}

/**
 * Holds every read of `group` until the returned function is called; the
 * reads then get what the group's earlier stub serves. Reads still held when
 * a test ends are answered there and then with a 503, so none outlives it.
 */
export const stubAgenticPending = (
  server: SetupServer,
  group: AgenticReadGroup
) => {
  let release = () => {};
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  held.add(release);
  server.use(
    ...readRoutes[group].map((route) =>
      handler(route.method, route.path, async (_req, res, ctx) => {
        await released;
        // A response here ends the request; none passes it to the next stub.
        return isBetweenTests ? res(ctx.status(503)) : undefined;
      })
    )
  );
  return () => {
    held.delete(release);
    release();
  };
};
