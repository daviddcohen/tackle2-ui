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
 * Modules: `replies.ts` and `fixtures.ts` hold the shared types; `reads.ts`
 * and `writes.ts` are the entry points.
 * - The configuration plane (Skills, Skill collections, Models, Providers,
 *   Agents) is Hub resources that reference each other by name, and one
 *   domain read is several Hub reads. Its fixtures go into one per-test
 *   graph (`config-graph.ts`); `config-reads.ts` serves the Hub and
 *   proposed routes from it, encoding domain fixtures with the inverse
 *   adapters (`@app/agentic/adapters/inverse`), and `config-writes.ts`
 *   decodes the Hub writes back into the domain payloads the tests read.
 *   An operation the REST layer spreads over several PUTs
 *   (`skills.setCollections`, `skillCollections.setAgents`, a Skill's
 *   agent associations) is rebuilt from them against what the last list
 *   served: the members in list order, then the added ones in request
 *   order. A write that changes nothing sends no PUT, so it logs nothing.
 * - The execution plane keeps one request per operation: `read-routes.ts`
 *   and `write-routes.ts` hold its transport (paths, wire shapes, status
 *   codes, headers).
 *
 * Transport changes. Paths, wire shapes, status codes and headers live only
 * in the route and config modules, so a transport change edits those and
 * not the tests. Still to map when the execution plane moves to the Hub:
 * - `applicationMigrations.start`: one workflow run per application; the
 *   request (plan selection, target profiles) is not in any one of them.
 * - Reads `applicationMigrations` and `stageAgentRuns`: the client composes
 *   them from several resources, so the encoders must invert that.
 * The configuration graph is the pattern: share fixture state between
 * reads and writes so a decoder can rebuild the domain payload, or move the
 * assertion to a test of the REST function.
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
