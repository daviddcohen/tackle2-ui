import {
  DefaultBodyType,
  ResponseComposition,
  RestContext,
  RestHandler,
  rest,
} from "msw";

/** Answers an expected write with its operation's default reply. */
export const defaultReply: unique symbol = Symbol("defaultReply");

/** A failed request: the API answers `status` (with `message` when given). */
export class AgenticError {
  constructor(
    readonly status: number,
    readonly message?: string
  ) {}
}

/** A failure to return from a fixture or reply. */
export const agenticError = (status: number, message?: string) =>
  new AgenticError(status, message);

/**
 * What a request is answered with: a value, a failure, or a function of the
 * request that returns either (a promise holds the request until it settles).
 */
export type AgenticReply<T, Request> =
  | T
  | AgenticError
  | ((request: Request) => T | AgenticError | Promise<T | AgenticError>);

const isReplyFunction = <T, Request>(
  reply: AgenticReply<T, Request>
): reply is (
  request: Request
) => T | AgenticError | Promise<T | AgenticError> =>
  typeof reply === "function";

export const resolveReply = async <T, Request>(
  reply: AgenticReply<T, Request>,
  request: Request
): Promise<T | AgenticError> =>
  isReplyFunction(reply) ? reply(request) : reply;

export type Res = ResponseComposition<DefaultBodyType>;

/** The response to a failure: its status, and its message as JSON. */
export const failure = (res: Res, ctx: RestContext, error: AgenticError) =>
  res(
    ctx.status(error.status),
    ...(error.message != null ? [ctx.json({ message: error.message })] : [])
  );

export type Method = "get" | "post" | "put" | "delete";

/** The handlers the stubs made, told apart from a test's own. */
const stubHandlers = new WeakSet<object>();

export const isStubHandler = (candidate: object) => stubHandlers.has(candidate);

export const handler = (
  method: Method,
  path: string,
  resolver: Parameters<typeof rest.get>[1]
): RestHandler => {
  const made = rest[method](path, resolver);
  stubHandlers.add(made);
  return made;
};
