import type { SetupServer } from "msw/node";

import { isConfigWriteGroup } from "./config-graph";
import { configHandlers } from "./config-handlers";
import { recordConfigWrites } from "./config-writes";
import {
  AgenticError,
  type AgenticReply,
  defaultReply,
  failure,
  handler,
  resolveReply,
} from "./replies";
import { reportUnexpected } from "./unexpected";
import {
  type AgenticWriteGroup,
  type AgenticWrites,
  type ExecutionWriteGroup,
  type PayloadOf,
  type ResponseOf,
  type Write,
  type WriteRoute,
  writeRoutes,
} from "./write-routes";

export { defaultReply };
export { assertNoUnexpectedAgenticWrites } from "./unexpected";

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
      reportUnexpected(name, payload);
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

const recordExecutionWrites = <Group extends ExecutionWriteGroup>(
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

/**
 * Records every write of `group` with its decoded payload, per operation:
 * what the app passed to the API (`update` gets the id and the request,
 * `delete` the id). Failed writes are recorded too.
 *
 * Only the operations in `expected` succeed: each answers its reply, or with
 * `defaultReply` its default (`create` answers the created resource, named
 * as the Hub names it; `start` echoes the payload with an id, `created-1`,
 * ...; starting migrations answers no plan runs; every other write answers
 * no content). Any other operation of the group answers 500 and fails the
 * test when it ends, naming the operation and its payload. A later call for
 * the same group replaces all of the earlier one.
 *
 * The configuration groups (skills, skillCollections, skillAssociations,
 * models, providers, agents) are Hub resource writes, decoded back into
 * these payloads (`config-writes.ts`).
 */
export const recordAgenticWrites = <Group extends AgenticWriteGroup>(
  server: SetupServer,
  group: Group,
  expected: AgenticWriteReplies<Group>
): AgenticWriteLog<Group> => {
  if (isConfigWriteGroup(group)) {
    const log = recordConfigWrites(group, expected);
    server.use(...configHandlers());
    return log as unknown as AgenticWriteLog<Group>;
  }
  return recordExecutionWrites(
    server,
    group as ExecutionWriteGroup,
    expected as AgenticWriteReplies<ExecutionWriteGroup>
  ) as unknown as AgenticWriteLog<Group>;
};
