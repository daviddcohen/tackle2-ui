/**
 * MSW stubs of the agentic API for page, component and hook tests, in domain
 * terms: tests hand over domain fixtures (`Skill[]`, `PlanRun[]`, ...) and
 * read back the domain payloads the app wrote.
 *
 * - `stubAgentic(server, fixtures)` serves the reads of each group given.
 * - `stubAgenticError(server, group, status)` fails every read of a group.
 * - `stubAgenticPending(server, group)` holds every read of a group until
 *   the returned release is called (held reads are answered after each test).
 * - `recordAgenticWrites(server, group, expected)` records the writes of a
 *   group as decoded payloads. Only the operations in `expected` succeed; any
 *   other write of the group fails the test.
 *
 * Each fixture or reply is a value, an `agenticError()`, or a function of the
 * request (sync or async) that returns either, called per request. Later
 * calls override earlier ones for the groups they name, as `server.use` does.
 *
 * Modules: `replies.ts` and `fixtures.ts` hold the shared types,
 * `read-routes.ts` and `write-routes.ts` the domain data of each read and
 * write group; `reads.ts` and `writes.ts` are the entry points. Every
 * group is served on the Hub and proposed routes the REST layer calls:
 * the fixtures go into one per-test graph (`fixture-graph.ts`), the read
 * modules (`config-reads.ts`, `execution-reads.ts`) encode them with the
 * inverse adapters (`@app/agentic/adapters/inverse`, `.../execution-inverse`)
 * and the write modules (`config-writes.ts`, `execution-writes.ts`) decode
 * the Hub writes back into the domain payloads the tests read. Each stub
 * call registers every route (`hub-handlers.ts`); a route none of whose
 * groups the test stubbed or records passes the request on.
 *
 * Transport changes. Paths, wire shapes, status codes and headers live only
 * in those read and write modules, so a transport change edits them and not
 * the tests. Where one domain operation is several Hub requests:
 * - Configuration: `skills.setCollections`, `skillCollections.setAgents` and
 *   a Skill's agent associations are one PUT per changed resource, rebuilt
 *   against what the last list served: the members in list order, then the
 *   added ones in request order. A write that changes nothing sends no
 *   PUT, so it logs nothing.
 * - `plans.update` reads the workflow, then PUTs it: a stage keeps its id
 *   when the workflow read had it, and exclusions the read had and the PUT
 *   drops log as `excludedSkills: []`. `plans.create` logs stages without
 *   ids (the client makes up their names).
 * - `planRuns.approve` reads the batch, then POSTs a decision on each of
 *   its workflow runs whose stage awaits one: the decisions on one stage
 *   between two workflow run list reads log as one `{ runId, stageId }`.
 * - `applicationMigrations.decide` reads the workflow runs, then POSTs the
 *   decision on the application's latest awaiting stage: it logs
 *   `{ applicationId, decision }`.
 * - `applicationMigrations.start` reads the migration paths, then POSTs one
 *   workflow run per application. Each POST logs what it was started with
 *   (`WorkflowRunStart`): the request is not rebuilt, as the plan
 *   selection and the picks that led to each run are not on the wire.
 * And where one domain read is composed from several:
 * - `planRuns`: the workflow runs of a batch and the plans, agents and
 *   applications they reference. `stageAgentRuns`: the stage AgentRuns the
 *   workflow runs name (by name, one read each), read apart from the plan
 *   run, so their fixture failing or holding leaves the plan run read
 *   alone. A stage AgentRun's resource (`agentRunResources`) is the same
 *   route: a failure of it fails those reads too.
 * - `plans`: the workflows, joined with the workflow runs (`runCount`, in
 *   the list only: one plan's count comes from its plan runs), the
 *   migration paths (`migrationPaths`, `applicationImpact`) and the agents
 *   and skills they name. The Hub reports the migration paths of every plan
 *   or of none: with every plan's `migrationPaths` undefined their read
 *   fails, else a plan without them has none; `applicationImpact` counts
 *   the applications its migration paths list.
 * - `agentTestRuns`: the AgentRuns without a workflow run, joined with the
 *   agents, skills and applications they name.
 * - `applicationMigrations`: one aggregate read
 *   (`/hub/agentic/applicationmigrations?application=`).
 */
export { AgenticError, type AgenticReply, agenticError } from "./replies";
export {
  type CollectionRead,
  type LogFixture,
  type TranscriptFixture,
  recordedUpdate,
} from "./fixtures";
export type { AgenticReadGroup, AgenticReads } from "./read-routes";
export {
  type AgenticFixtures,
  stubAgentic,
  stubAgenticError,
  stubAgenticPending,
} from "./reads";
export type { AgenticWriteGroup, AgenticWrites, Write } from "./write-routes";
export {
  type AgenticWriteLog,
  type AgenticWriteReplies,
  assertNoUnexpectedAgenticWrites,
  defaultReply,
  recordAgenticWrites,
} from "./writes";
