import type { SetupServer } from "msw/node";

import { pushPending, pushReply } from "./fixture-graph";
import { hold } from "./held";
import { hubHandlers } from "./hub-handlers";
import type { AgenticReadGroup, AgenticReads } from "./read-routes";
import { type AgenticReply, agenticError } from "./replies";

export type AgenticFixtures = {
  [Group in AgenticReadGroup]?: AgenticReply<
    AgenticReads[Group]["data"],
    AgenticReads[Group]["request"]
  >;
};

/** Serves the reads of each group in `fixtures`. */
export const stubAgentic = (server: SetupServer, fixtures: AgenticFixtures) => {
  const push = <Group extends AgenticReadGroup>(group: Group) => {
    const reply = fixtures[group];
    if (reply !== undefined) pushReply<Group>(group, reply);
  };
  (Object.keys(fixtures) as AgenticReadGroup[]).forEach(push);
  server.use(...hubHandlers(server));
};

/** Fails every read of `group` with `status` (and `message` when given). */
export const stubAgenticError = (
  server: SetupServer,
  group: AgenticReadGroup,
  status: number,
  message?: string
) => {
  pushReply(group, agenticError(status, message));
  server.use(...hubHandlers(server));
};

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
  pushPending(group, released);
  server.use(...hubHandlers(server));
  return release;
};
