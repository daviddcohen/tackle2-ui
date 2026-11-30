import type { ProposedFields } from "../../../agentic/adapters";
import { capabilities } from "../../../agentic/capabilities";

/**
 * The proposed spec fields a write may carry now, from the capability map:
 * read at call time, so `withCapabilities()` applies in tests.
 */
export const proposedFields = (): ProposedFields => ({
  descriptions: capabilities.entityDescriptions,
  agentCapabilities: capabilities.agentCapabilities,
  credentials: capabilities.modelCredentials,
});
