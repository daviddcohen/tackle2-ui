import type { HttpHandler } from "msw/http";
import type { SetupServer } from "msw/node";

import { configReadHandlers } from "./config-reads";
import { configWriteHandlers } from "./config-writes";
import { executionReadHandlers } from "./execution-reads";
import { executionWriteHandlers } from "./execution-writes";
import { bindServer } from "./fixture-graph";

/**
 * The Hub and proposed routes of the agentic API, answered from the
 * fixture graph. Registered with each stub call; a route whose groups the
 * test did not stub or record passes the request on.
 */
export const hubHandlers = (server: SetupServer): HttpHandler[] => {
  bindServer(server);
  return [
    ...configWriteHandlers(),
    ...executionWriteHandlers(),
    ...configReadHandlers(),
    ...executionReadHandlers(),
  ];
};
