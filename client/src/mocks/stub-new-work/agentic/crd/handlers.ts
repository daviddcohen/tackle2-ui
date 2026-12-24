/**
 * MSW handlers for the agentic mock, by stub group, in the order MSW tries
 * them:
 * - `proposed` (`agentic-proposed`): what no Hub serves, the proposed
 *   routes (`proposed-handlers.ts`). They come first: some share a prefix
 *   with a Hub route (`workflows/skills/resolve`, `agentruns/:name/logs`).
 * - `hub` (`agentic`): the routes the Hub serves, the configuration plane
 *   (`config-codec.ts`) and the execution plane (`execution-codec.ts`),
 *   accepting and serving proposed fields while `proposed` is on.
 */
import { type HttpHandler } from "msw/http";

import proposedHandlers from "../proposed-handlers";

import { configResourceHandlers } from "./config-codec";
import { executionResourceHandlers } from "./execution-codec";

export const agenticHandlers = ({
  hub,
  proposed,
}: {
  hub: boolean;
  proposed: boolean;
}): HttpHandler[] => [
  ...(proposed ? proposedHandlers : []),
  ...(hub
    ? [
        ...configResourceHandlers({ proposed }),
        ...executionResourceHandlers({ proposed }),
      ]
    : []),
];

/** Every agentic route, as `MOCK=stub` serves them. */
export default agenticHandlers({ hub: true, proposed: true });
