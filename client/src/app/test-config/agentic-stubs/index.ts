/**
 * MSW stubs of the agentic API for page, component and hook tests, in domain
 * terms: tests hand over domain fixtures (`Skill[]`, `PlanRun[]`, ...) and
 * read back the domain payloads the app wrote.
 *
 * - `stubAgentic(server, fixtures)` serves the reads of each group given.
 * - `stubAgenticError(server, group, status)` fails every read of a group.
 * - `stubAgenticPending(server, group)` holds every read of a group until
 *   the returned release is called (held reads are answered after each test).
 * - `stopListReads(server, path, how)` holds or refuses the reads of one list
 *   from then on, as after a save the Hub took.
 * - `recordAgenticWrites(server, group, expected)` records the writes of a
 *   group as decoded payloads. Only the operations in `expected` succeed; any
 *   other write of the group fails the test.
 * - `recordProposedRequests(server)` records the requests to proposed routes
 *   (`PROPOSED_AGENTIC_PATHS`), for tests with every capability off.
 *
 * Each fixture or reply is a value, an `agenticError()`, or a function of the
 * request (sync or async) that returns either, called per request. Later
 * calls override earlier ones for the groups they name, as `server.use` does.
 *
 * Paths, wire shapes and status codes are only in the read and write modules
 * (`config-*.ts`, `execution-*.ts`). Where one domain operation is several
 * Hub requests:
 * - `plans.update` reads the workflow, then PUTs it: a stage keeps its id
 *   when the workflow read had it, and exclusions the read had and the PUT
 *   drops log as `excludedSkills: []`. `plans.create` logs stages without
 *   ids (the client makes up their names).
 * - `planRuns.decide` POSTs a decision on the awaiting stage of each listed
 *   run: each logs `{ name, stageId, decision }`.
 * - `applicationMigrations.start` reads the plans and the Agents (and, on
 *   a retry, the workflow runs), then reads each application and POSTs its
 *   workflow run. Each POST logs what it was started with
 *   (`WorkflowRunStart`); the application is there unless the test says not.
 * And where one domain read is composed from several:
 * - `planRuns`: the workflow runs (the list, or one by name) and the plans,
 *   agents and applications they reference. `stageAgentRuns`: the stage AgentRuns the
 *   workflow runs name (by name, one read each), read apart from the plan
 *   run, so their fixture failing or holding leaves the plan run read
 *   alone. A stage AgentRun's resource (`agentRunResources`) is the same
 *   route: a failure of it fails those reads too.
 * - `plans`: the workflows, joined with the workflow runs (`runCount`, in
 *   the list only: one plan's count comes from its plan runs), the
 *   migration paths (`migrationPaths`, `applicationImpact`) and the agents
 *   and skills they name. The migration paths are one proposed read for all
 *   plans: it fails when every plan's `migrationPaths` is undefined, else a
 *   plan without them has none; `applicationImpact` counts the applications
 *   its migration paths list.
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
export { stopListReads } from "./list-reads";
export { recordProposedRequests } from "./proposed-requests";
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
