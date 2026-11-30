import { EntityId } from "../../../agentic";
import { hub } from "../../rest";

const AGENTIC = hub`/agentic`;
const PROTOTYPE_BASE = hub`/prototype/agentic`;

export const id = (value: EntityId) => encodeURIComponent(value);

/**
 * The agentic routes the Hub serves today (tackle2-hub
 * `internal/api/agentic.go` `AddRoutes`): each is a list (GET, POST) and
 * `<path>/:name` (GET, PUT, DELETE) of a konveyor.io/v1alpha1 resource.
 * `api/rest/agent-runs.ts` calls them; the mock and the test stubs serve
 * them from here.
 */
export const HUB_AGENTIC_PATHS = {
  agents: `${AGENTIC}/agents`,
  skills: `${AGENTIC}/skills`,
  skillCollections: `${AGENTIC}/skillcollections`,
  gateways: `${AGENTIC}/gateways`,
  agentRuns: `${AGENTIC}/agentruns`,
  workflows: `${AGENTIC}/workflows`,
  workflowRuns: `${AGENTIC}/workflowruns`,
} as const;

/**
 * Routes the UI calls only while their capability is on (`capabilities.ts`).
 * No Hub serves them yet: they are the proposed contract, served by the
 * development mock (`MOCK=stub`, or `MOCK=stub=agentic-proposed` next to a
 * real Hub). Templates name their parameters (`:name` is a resource name,
 * `:id` a Hub id); fill them with `pathOf`. Wire types are in
 * `api/agentic/proposed.ts`.
 */
export const PROPOSED_AGENTIC_PATHS = {
  /**
   * Model providers (`providers`), with the semantics of every agentic
   * resource (`crd/hub-resource.ts` in the mock).
   * - GET: `ProviderResource[]`.
   * - POST `ProviderResource` (`metadata.name` and `spec`): 201 with the
   *   created `ProviderResource`.
   */
  providers: `${AGENTIC}/providers`,
  /**
   * One model provider (`providers`).
   * - GET: `ProviderResource`, 404 when unknown.
   * - PUT `{ metadata, spec }`: 204; the spec is replaced, as on every
   *   agentic resource.
   * - DELETE: 204.
   */
  provider: `${AGENTIC}/providers/:name`,
  /**
   * The models a provider's endpoint offers (`providers`).
   * - GET: `ProviderModel[]`, from the provider's model listing.
   */
  providerModels: `${AGENTIC}/providers/:name/models`,
  /**
   * The organization default Gateway (`defaultModel`), a Hub setting.
   * - GET: the Gateway name as a JSON string, `""` when none is set (the
   *   Hub seeds its settings; a 404 reads the same).
   * - PUT a JSON string (the Gateway name): 204.
   */
  defaultGateway: hub`/settings/agentic.gateway.default`,
  /**
   * The migration plans that use a skill (`skillPlans`).
   * - GET: `SkillWorkflows`, the plans (AgentWorkflows) whose resolved
   *   skills include the SkillCard, with where each stage gets it from;
   *   404 when the SkillCard is unknown.
   */
  skillWorkflows: `${AGENTIC}/skills/:name/workflows`,
  /**
   * Every attachment of a skill to an archetype, a target profile or an
   * application (`hubScopeSkills`).
   * - GET: `SkillAttachment[]`.
   */
  skillAttachments: `${AGENTIC}/skillattachments`,
  /**
   * The archetypes, target profiles and applications one skill is attached
   * to (`hubScopeSkills`).
   * - PUT `SkillAttachmentsRequest`: 204; replaces the skill's attachments.
   */
  skillCardAttachments: `${AGENTIC}/skills/:name/attachments`,
  /**
   * The skills attached to an archetype (`hubScopeSkills`), modeled on
   * `PUT /hub/applications/:id/tags`.
   * - PUT `AttachedSkillsRequest`: 204; replaces the set.
   */
  archetypeSkills: hub`/archetypes/:id/skills`,
  /**
   * The skills attached to one target profile of an archetype
   * (`hubScopeSkills`).
   * - PUT `AttachedSkillsRequest`: 204; replaces the set.
   */
  targetProfileSkills: hub`/archetypes/:id/targetprofiles/:profile/skills`,
  /**
   * The skills attached to an application (`hubScopeSkills`).
   * - PUT `AttachedSkillsRequest`: 204; replaces the set.
   */
  applicationSkills: hub`/applications/:id/skills`,
} as const;

/**
 * A route template with its parameters filled in, each URL-encoded:
 * `pathOf(PROPOSED_AGENTIC_PATHS.provider, { name: "anthropic" })`.
 */
export const pathOf = (
  template: string,
  params: Readonly<Record<string, string | number>>
) =>
  template.replace(/:([A-Za-z]+)/g, (_, key: string) => {
    const value = params[key];
    if (value == null) throw new Error(`${template}: no value for :${key}`);
    return encodeURIComponent(String(value));
  });

/**
 * The prototype contract, served only by the development mock until each
 * group moves to the Hub paths above: the execution plane (plans, runs,
 * application migrations). The configuration plane is on the Hub paths.
 */
export const AGENTIC_ENDPOINTS = {
  agentRuns: `${PROTOTYPE_BASE}/agent-runs`,
  plans: `${PROTOTYPE_BASE}/plans`,
  planSkillsResolve: `${PROTOTYPE_BASE}/plans/skills/resolve`,
  archetypes: `${PROTOTYPE_BASE}/archetypes`,
  planRuns: `${PROTOTYPE_BASE}/plan-runs`,
  applicationMigrations: `${PROTOTYPE_BASE}/application-migrations`,
} as const;
