import type { SetupServer } from "msw/node";

import {
  AgenticError,
  type AgenticReply,
  failure,
  handler,
  resolveReply,
} from "./replies";
import {
  type AgenticWriteGroup,
  type AgenticWrites,
  type PayloadOf,
  type ResponseOf,
  type Write,
  type WriteRoute,
  writeRoutes,
} from "./write-routes";

/** Answers an expected write with its operation's default reply. */
export const defaultReply: unique symbol = Symbol("defaultReply");

type OperationReply<W> =
  | typeof defaultReply
  | AgenticReply<ResponseOf<W>, PayloadOf<W>>;

/**
 * The operations of a group the test expects, each with its reply (or
 * `defaultReply`). Any other operation of the group is unexpected.
 */
export type AgenticWriteReplies<Group extends AgenticWriteGroup> = {
  [Op in keyof AgenticWrites[Group]]?: OperationReply<AgenticWrites[Group][Op]>;
};

/** The payloads recorded per operation, in request order. */
export type AgenticWriteLog<Group extends AgenticWriteGroup> = {
  [Op in keyof AgenticWrites[Group]]: PayloadOf<AgenticWrites[Group][Op]>[];
};

type Operation<Group extends AgenticWriteGroup> = Extract<
  keyof AgenticWrites[Group],
  string
>;

/** Writes no test expected, reported when the test ends. */
const unexpected: string[] = [];

/**
 * Throws when the app sent a write the test did not expect, naming each one,
 * and forgets them. Runs after each test, so such a write fails the test.
 */
export const assertNoUnexpectedAgenticWrites = () => {
  const writes = unexpected.splice(0);
  if (writes.length > 0) {
    throw new Error(
      `Unexpected agentic writes (not expected by recordAgenticWrites):\n${writes.join("\n")}`
    );
  }
};

if (typeof afterEach === "function") {
  afterEach(assertNoUnexpectedAgenticWrites);
}

const serveOperation = <Payload, Response>(
  name: string,
  route: WriteRoute<Payload, Response>,
  reply: OperationReply<Write<Payload, Response>> | undefined,
  log: Payload[],
  nextCount: () => number
) =>
  handler(route.method, route.path, async (req, res, ctx) => {
    const payload = await route.payload(req);
    log.push(payload);
    const count = nextCount();
    if (reply === undefined) {
      unexpected.push(`${name} ${JSON.stringify(payload)}`);
      return res(
        ctx.status(500),
        ctx.json({ message: `Unexpected agentic write ${name}` })
      );
    }
    const body =
      reply === defaultReply
        ? route.reply(payload, count)
        : await resolveReply(reply, payload);
    if (body instanceof AgenticError) return failure(res, ctx, body);
    return body === undefined
      ? res(ctx.status(204))
      : res(ctx.status(route.status), ctx.json(body));
  });

/**
 * Records every write of `group` with its decoded payload, per operation:
 * what the app passed to the API (`update` gets the id and the request,
 * `delete` the id). Failed writes are recorded too.
 *
 * Only the operations in `expected` succeed: each answers its reply, or with
 * `defaultReply` its default (`create` and `start` echo the payload with an
 * id, `created-1`, ...; `setDefault` answers the model; starting migrations
 * answers no plan runs; every other write answers no content). Any other
 * operation of the group answers 500 and fails the test when it ends, naming
 * the operation and its payload. A later call for the same group replaces
 * all of the earlier one.
 */
export const recordAgenticWrites = <Group extends AgenticWriteGroup>(
  server: SetupServer,
  group: Group,
  expected: AgenticWriteReplies<Group>
): AgenticWriteLog<Group> => {
  const routes = writeRoutes[group];
  const log = {} as AgenticWriteLog<Group>;
  let count = 0;
  const nextCount = () => (count += 1);
  const serve = <Op extends Operation<Group>>(op: Op) => {
    const payloads: AgenticWriteLog<Group>[Op] = [];
    log[op] = payloads;
    return serveOperation(
      `${group}.${op}`,
      routes[op],
      expected[op],
      payloads,
      nextCount
    );
  };
  server.use(...(Object.keys(routes) as Operation<Group>[]).map(serve));
  return log;
};
