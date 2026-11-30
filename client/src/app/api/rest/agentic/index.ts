/**
 * REST client for the agentic migration UI.
 *
 * Every function returns typed data (never the AxiosResponse). Creates take a
 * request type without server-owned fields and resolve to the created entity;
 * updates and deletes resolve to `void` (the Hub answers PUT and DELETE with
 * 204 No Content). The client never mints ids.
 *
 * All paths live in `./paths.ts`. The configuration plane (skills, skill
 * collections, models, providers, agents) calls the Hub's agentic resources
 * (`HUB_AGENTIC_PATHS`) and, while a capability is on, the proposed routes
 * (`PROPOSED_AGENTIC_PATHS`); the execution plane still calls the prototype
 * contract (`AGENTIC_ENDPOINTS`, `/hub/prototype/agentic/*`, served by MSW in
 * development). Each function group (one file per group) notes its real
 * backend equivalent, using the legend from the backend integration map:
 *   - exists:  the Hub serves it; only the shape differs (needs an adapter)
 *   - partial: an equivalent exists with different semantics or transport
 *   - missing: no Hub endpoint yet; a contract has to be designed
 *
 * To integrate a real backend, replace the functions of a group with calls to
 * the Hub endpoint plus an adapter that maps the Hub shape to the domain types
 * in `@app/agentic`. Hooks in `@app/queries/agentic` keep their signatures.
 * `../agentic-hub.ts` does this for the groups the Hub serves and is the
 * starting point; docs/agentic-handoff.md has the full inventory (the status
 * notes in each group's file match its section 3).
 */
export * from "./agent-run-observability";
export * from "./agent-test-runs";
export * from "./agents";
export * from "./application-migrations";
export * from "./models";
export { AGENTIC_ENDPOINTS } from "./paths";
export * from "./plan-runs";
export * from "./plans";
export * from "./providers";
export * from "./skill-collections";
export * from "./skills";
