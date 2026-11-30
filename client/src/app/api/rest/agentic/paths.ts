import { EntityId } from "../../../agentic";
import { hub } from "../../rest";

const PROTOTYPE_BASE = hub`/prototype/agentic`;

export const id = (value: EntityId) => encodeURIComponent(value);

/** The single place to change agentic endpoint paths. */
export const AGENTIC_ENDPOINTS = {
  skills: `${PROTOTYPE_BASE}/skills`,
  skillCollections: `${PROTOTYPE_BASE}/skill-collections`,
  models: `${PROTOTYPE_BASE}/models`,
  providers: `${PROTOTYPE_BASE}/providers`,
  agents: `${PROTOTYPE_BASE}/agents`,
  agentRuns: `${PROTOTYPE_BASE}/agent-runs`,
  plans: `${PROTOTYPE_BASE}/plans`,
  planSkillsResolve: `${PROTOTYPE_BASE}/plans/skills/resolve`,
  archetypes: `${PROTOTYPE_BASE}/archetypes`,
  applications: `${PROTOTYPE_BASE}/applications`,
  planRuns: `${PROTOTYPE_BASE}/plan-runs`,
  applicationMigrations: `${PROTOTYPE_BASE}/application-migrations`,
} as const;
