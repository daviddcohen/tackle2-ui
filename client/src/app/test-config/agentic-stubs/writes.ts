import type { SetupServer } from "msw/node";

import { recordConfigWrites } from "./config-writes";
import {
  type ExecutionWriteGroup,
  recordExecutionWrites,
} from "./execution-writes";
import { isConfigWriteGroup } from "./fixture-graph";
import { hubHandlers } from "./hub-handlers";
import { type AgenticReply, defaultReply } from "./replies";
import type {
  AgenticWriteGroup,
  AgenticWrites,
  PayloadOf,
  ResponseOf,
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

/**
 * Records every write of `group` with its decoded payload, per operation:
 * what the app passed to the API (`update` gets the id and the request,
 * `delete` the id), decoded from the Hub requests (`config-writes.ts`,
 * `execution-writes.ts`). Failed writes are recorded too.
 *
 * Only the operations in `expected` succeed: each answers its reply, or with
 * `defaultReply` its default (a create answers the resource as created,
 * named as the client named it; an agent test run start the created
 * AgentRun; a migration start each created workflow run; every other write
 * answers no content). A reply that is a domain entity is laid over what
 * was created. Any other operation of the group answers 500 and fails the
 * test when it ends, naming the operation and its payload. A later call for
 * the same group replaces all of the earlier one.
 */
export const recordAgenticWrites = <Group extends AgenticWriteGroup>(
  server: SetupServer,
  group: Group,
  expected: AgenticWriteReplies<Group>
): AgenticWriteLog<Group> => {
  const replies = expected as Record<string, unknown>;
  const log = isConfigWriteGroup(group)
    ? recordConfigWrites(group, replies)
    : recordExecutionWrites(group as ExecutionWriteGroup, replies);
  server.use(...hubHandlers(server));
  return log as unknown as AgenticWriteLog<Group>;
};
