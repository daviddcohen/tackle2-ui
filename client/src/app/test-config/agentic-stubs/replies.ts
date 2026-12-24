import { type HttpHandler, HttpResponse, http } from "msw/http";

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

/** The response to a failure: its status, and its message as the Hub sends it. */
export const failure = ({ status, message }: AgenticError) =>
  message != null
    ? HttpResponse.json({ error: message }, { status })
    : new HttpResponse(null, { status });

export type Method = "get" | "post" | "put" | "patch" | "delete";

/** The handlers the stubs made, told apart from a test's own. */
const stubHandlers = new WeakSet<object>();

export const isStubHandler = (candidate: object) => stubHandlers.has(candidate);

export const handler = (
  method: Method,
  path: string,
  resolver: Parameters<typeof http.get>[1]
): HttpHandler => {
  const made = http[method](path, resolver);
  stubHandlers.add(made);
  return made;
};
