/**
 * Pure mappers between the agentic backend contract
 * (`@app/api/agentic/contract`, konveyor.io/v1alpha1 CRDs the Hub serves
 * under `/hub/agentic/*`, plus the proposed fields of
 * `@app/api/agentic/proposed`) and the UI domain types (`@app/agentic`).
 * The REST layer (`@app/api/rest/agentic`) reads and writes through them.
 *
 * The inverse mappers (`inverse.ts`, `execution-inverse.ts`) serve the
 * development mock and the test stubs and are imported from their files.
 * Each entity's file opens with what it maps (for example `models.ts`:
 * Model <-> Gateway).
 */
export * from "./agent-runs";
export * from "./agents";
export * from "./application-migrations";
export * from "./common";
export * from "./models";
export * from "./plan-runs";
export * from "./plans";
export * from "./skills";
export * from "./transcript";
