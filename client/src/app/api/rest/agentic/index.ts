/**
 * REST client for the agentic migration UI.
 *
 * Every function returns typed domain data (never the AxiosResponse),
 * mapped from the Hub's wire shapes by the adapters (`@app/agentic/adapters`).
 * Creates take a request type without server-owned fields and resolve to
 * the created entity; updates, deletes and decisions resolve to `void` (the
 * Hub answers PUT and DELETE with 204 No Content), and the caller refetches.
 *
 * All paths live in `./paths.ts`: the konveyor.io/v1alpha1 resources the
 * Hub serves (`HUB_AGENTIC_PATHS`) and the proposed routes
 * (`PROPOSED_AGENTIC_PATHS`), called only while their capability is on
 * (`@app/agentic/capabilities`). Each function group (one file per group)
 * says which resources it reads and joins and which proposed fields and
 * routes it uses; docs/agentic-handoff.md has the full inventory.
 */
export * from "./agent-run-observability";
export * from "./agent-test-runs";
export * from "./agents";
export * from "./application-migrations";
export * from "./models";
export * from "./plan-runs";
export * from "./plan-skills";
export * from "./plans";
export * from "./providers";
export * from "./skill-collections";
export * from "./skills";
