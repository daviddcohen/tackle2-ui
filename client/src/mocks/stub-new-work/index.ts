import { type RestHandler } from "msw";

import { config } from "../config";

import { agenticHandlers } from "./agentic/crd/handlers";
import applications from "./applications";
import archetypes from "./archetypes";
import assessments from "./assessments";
import devSupport from "./dev-support";
import platforms from "./platforms";
import questionnaires from "./questionnaires";
import stakeholders from "./stakeholders";

const enableMe = (me: string) =>
  config.stub === "*" ||
  (Array.isArray(config.stub) ? (config.stub as string[]).includes(me) : false);

/**
 * Return the stub-new-work handlers that are enabled by config.
 */
const enabledStubs: RestHandler[] = [
  // The agentic API in two groups: `agentic` is the routes the Hub serves
  // (`/hub/agentic/*` resources), `agentic-proposed` the routes no Hub
  // serves yet, so `MOCK=stub=agentic-proposed` next to a real Hub fakes
  // only those. First, so the proposed default-model setting answers before
  // the `dev-support` settings.
  ...agenticHandlers({
    hub: enableMe("agentic"),
    proposed: enableMe("agentic-proposed"),
  }),
  ...(enableMe("applications") ? applications : []),
  ...(enableMe("archetypes") ? archetypes : []),
  ...(enableMe("assessments") ? assessments : []),
  ...(enableMe("questionnaires") ? questionnaires : []),
  ...(enableMe("stakeholders") ? stakeholders : []),
  ...(enableMe("platforms") ? platforms : []),
  // Non-agentic hub endpoints the agentic mock data needs (identities, tags,
  // tasks, settings, ...). A separate group so
  // `MOCK=stub=agentic,agentic-proposed.pass` against a real hub fakes only
  // the agentic API.
  ...(enableMe("dev-support") ? devSupport : []),
].filter(Boolean);

export default enabledStubs;
