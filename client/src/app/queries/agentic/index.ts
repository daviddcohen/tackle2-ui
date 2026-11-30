/**
 * TanStack Query hooks for the agentic migration UI.
 *
 * Conventions:
 * - Keys come from `agenticKeys` and live under the `"agentic"` root, so a
 *   group (for example every plan query, list and detail) is invalidated with
 *   one call and nothing collides with upstream keys.
 * - Every mutation goes through `useAgenticMutation`, which invalidates the
 *   groups listed in `MUTATION_EFFECTS` (the single source for "what does
 *   this write change on the server") once the write settles, on success
 *   and on failure.
 * - Detail hooks are disabled until they have a usable id, never retry a 404
 *   and expose `isNotFound` separately from `fetchError`, so pages can tell
 *   "not found" from "the API failed".
 * - Hooks poll only while something they show can still change, and stop
 *   polling while the query is errored.
 * - `isLoading` means "first load in flight" (TanStack v4 `isInitialLoading`),
 *   so a disabled query never reports loading forever.
 */
export * from "./acp-session";
export * from "./agent-test-runs";
export * from "./agents";
export * from "./application-migrations";
export * from "./keys";
export * from "./models";
export * from "./mutation";
export * from "./observability";
export * from "./plan-runs";
export * from "./plan-skills";
export * from "./plans";
export * from "./policy";
export * from "./providers";
export * from "./skill-collections";
export * from "./skills";
