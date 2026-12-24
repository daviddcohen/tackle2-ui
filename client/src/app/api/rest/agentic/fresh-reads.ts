/**
 * The Hub sends no `Cache-Control`, and answers 304 to a read in the same
 * second as a write, so the browser would show the list from before a save.
 * Imported by the app entry.
 */
import axios, { InternalAxiosRequestConfig } from "axios";

import { hub } from "../../rest";

import { PROPOSED_AGENTIC_PATHS } from "./paths";

const isAgenticPath = (url: string) =>
  url.startsWith(hub`/agentic`) ||
  url === PROPOSED_AGENTIC_PATHS.defaultGateway;

export const freshAgenticRead = (config: InternalAxiosRequestConfig) => {
  if (config.method === "get" && isAgenticPath(config.url ?? "")) {
    config.headers.set("Cache-Control", "no-cache");
    config.headers.set("Pragma", "no-cache");
  }
  return config;
};

axios.interceptors.request.use(freshAgenticRead);
