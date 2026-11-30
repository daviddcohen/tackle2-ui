import type { RestHandler } from "msw";

import { configReadHandlers } from "./config-reads";
import { configWriteHandlers } from "./config-writes";

/**
 * The Hub routes of the configuration plane, answered from the fixture
 * graph. Registered with each stub call that touches the graph; a route
 * whose group the test did not stub or record passes the request on.
 */
export const configHandlers = (): RestHandler[] => [
  ...configWriteHandlers(),
  ...configReadHandlers(),
];
