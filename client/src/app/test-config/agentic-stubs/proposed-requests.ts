import type { SetupServer } from "msw/node";

import { PROPOSED_AGENTIC_PATHS } from "@app/api/rest/agentic/paths";

/** Each proposed route template as a pattern over a request path. */
const PROPOSED_PATTERNS = Object.values(PROPOSED_AGENTIC_PATHS).map(
  (template) =>
    new RegExp(
      `^${template.replace(/\./g, "\\.").replace(/:[A-Za-z]+/g, "[^/]+")}$`
    )
);

/**
 * Records every request the app sends to a proposed route (one no Hub
 * serves yet), as `<METHOD> <path>`, until `stop`: with every capability off
 * the list must stay empty.
 */
export const recordProposedRequests = (
  server: SetupServer
): { sent: string[]; stop: () => void } => {
  const sent: string[] = [];
  const record = ({ request }: { request: Request }) => {
    const path = new URL(request.url).pathname;
    if (PROPOSED_PATTERNS.some((pattern) => pattern.test(path))) {
      sent.push(`${request.method} ${path}`);
    }
  };
  server.events.on("request:start", record);
  return {
    sent,
    stop: () => {
      server.events.removeListener("request:start", record);
    },
  };
};
