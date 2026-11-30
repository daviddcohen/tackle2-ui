/**
 * The Hub answers a read with `Last-Modified` set to the time of the answer
 * and no `Cache-Control`, and answers a conditional GET made in the same
 * second with 304, even when a write came between. A browser that
 * revalidates a list it stored then shows the list from before the write:
 * a refetch after a save or a delete brings back the old objects. Agentic
 * reads therefore ask for an answer from the Hub, not from the cache: every
 * route under `/hub/agentic`, and the proposed routes elsewhere on the Hub
 * (`PROPOSED_AGENTIC_PATHS`, such as the default Gateway setting).
 *
 * Registered on import, from the app entry (`index.tsx`).
 */
import axios, { InternalAxiosRequestConfig } from "axios";

import { hub } from "../../rest";

import { PROPOSED_AGENTIC_PATHS } from "./paths";

const AGENTIC = hub`/agentic`;

/** A route template as a pattern: each `:param` is one path segment. */
const templatePattern = (template: string) =>
  new RegExp(
    `^${template
      .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
      .replace(/:[A-Za-z]+/g, "[^/?]+")}(?:\\?.*)?$`
  );

const PROPOSED = Object.values(PROPOSED_AGENTIC_PATHS).map(templatePattern);

const isAgenticPath = (url: string) =>
  url === AGENTIC ||
  url.startsWith(`${AGENTIC}/`) ||
  url.startsWith(`${AGENTIC}?`) ||
  PROPOSED.some((pattern) => pattern.test(url));

export const freshAgenticRead = (config: InternalAxiosRequestConfig) => {
  if (config.method === "get" && isAgenticPath(config.url ?? "")) {
    config.headers.set("Cache-Control", "no-cache");
    config.headers.set("Pragma", "no-cache");
  }
  return config;
};

axios.interceptors.request.use(freshAgenticRead);
