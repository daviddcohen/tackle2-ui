import { QueryClient } from "@tanstack/react-query";

import { EntityId } from "@app/agentic";
import { resetSharedLists } from "@app/api/rest/agentic/lists";

const AGENTIC_QUERY_ROOT = "agentic";

export type AgenticQueryGroup =
  | "skills"
  | "skillCollections"
  | "models"
  | "providers"
  | "availableModels"
  | "agents"
  | "agentTestRuns"
  | "plans"
  | "planSkills"
  | "skillPlans"
  | "planRuns"
  | "applicationMigrations"
  /** Stage agent runs: summaries, AgentRun resources, transcripts, logs. */
  | "agentRunObservability";

export const agenticKeys = {
  all: [AGENTIC_QUERY_ROOT] as const,
  group: (group: AgenticQueryGroup) => [AGENTIC_QUERY_ROOT, group] as const,
  list: (group: AgenticQueryGroup, params?: unknown) =>
    [AGENTIC_QUERY_ROOT, group, "list", params ?? null] as const,
  detail: (group: AgenticQueryGroup, id: EntityId) =>
    [AGENTIC_QUERY_ROOT, group, "detail", id] as const,
};

// ---------------------------------------------------------------------------
// Invalidation matrix
// ---------------------------------------------------------------------------

/**
 * For every write: the query groups whose server data the write can change
 * (directly, through server-maintained relationships, or through name
 * cascades on rename).
 */
export const MUTATION_EFFECTS = {
  skill: [
    "skills",
    "skillCollections",
    "agents",
    "plans",
    "planSkills",
    "skillPlans",
    "planRuns",
    "applicationMigrations",
    // A test run joins the names of its added skills.
    "agentTestRuns",
  ],
  skillCollection: [
    "skillCollections",
    "skills",
    "agents",
    "planSkills",
    "skillPlans",
    "applicationMigrations",
  ],
  // A stage agent run joins its Model's name and context window.
  model: ["models", "agents", "plans", "agentRunObservability"],
  provider: ["providers", "availableModels", "models"],
  agent: [
    "agents",
    "skills",
    "skillCollections",
    "plans",
    "planSkills",
    "skillPlans",
    "planRuns",
    "agentTestRuns",
    "applicationMigrations",
  ],
  agentTestRun: ["agentTestRuns"],
  plan: [
    "plans",
    "planSkills",
    "skillPlans",
    "planRuns",
    "applicationMigrations",
  ],
  startMigrations: [
    "applicationMigrations",
    "planRuns",
    "plans",
    "agentRunObservability",
  ],
  /**
   * A Hub target profile created, renamed or deleted (an archetype write):
   * plans derive their `migrationPaths` and application counts from target
   * profiles, application views list every profile, and previews resolve
   * the skills of the profiles a plan uses.
   */
  targetProfile: ["plans", "planSkills", "skillPlans", "applicationMigrations"],
  /**
   * A Hub application created, edited or deleted: the migration views
   * compose their preflight from the application (its repository), and plan
   * runs, agent runs and test runs join application names.
   */
  application: [
    "applicationMigrations",
    "planRuns",
    "agentRunObservability",
    "agentTestRuns",
  ],
  runDecision: ["planRuns", "applicationMigrations", "agentRunObservability"],
  // A deleted run frees its applications and its plan's Delete.
  planRunDelete: ["planRuns", "applicationMigrations", "plans"],
} as const satisfies Record<string, readonly AgenticQueryGroup[]>;

export type AgenticMutationKind = keyof typeof MUTATION_EFFECTS;

/**
 * Refetches what a write of `kind` can change. A list read still in flight
 * began before the write settled and can answer with what the write
 * replaced, so the refetches must not join it (`sharedList`): the reads in
 * flight are forgotten first.
 */
export const invalidateAgentic = (
  queryClient: QueryClient,
  kind: AgenticMutationKind
) => {
  resetSharedLists();
  return Promise.all(
    MUTATION_EFFECTS[kind].map((group) =>
      queryClient.invalidateQueries({ queryKey: agenticKeys.group(group) })
    )
  );
};
