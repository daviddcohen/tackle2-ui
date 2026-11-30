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
 * Modules: `read-routes.ts` and `write-routes.ts` hold the transport (paths,
 * wire shapes, status codes, headers); `reads.ts` and `writes.ts` serve and
 * record through them; `replies.ts` and `fixtures.ts` hold the shared types.
 *
 * Transport changes. Paths, wire shapes, status codes and headers live only
 * in the route modules. A transport where each operation is still one
 * request (Hub resources at Hub paths) changes those modules and not the
 * tests. These do not map one to one on the Hub, and need more than a route
 * change there:
 * - `skills.setCollections`: one PUT per changed SkillCollection, after
 *   reading the collections; the refusals (operator-managed collection, last
 *   member) come from the client, not from the reply.
 * - `skillCollections.setAgents`: one PUT per changed Agent, likewise.
 * - `applicationMigrations.start`: one workflow run per application; the
 *   request (plan selection, target profiles) is not in any one of them.
 * - Reads `applicationMigrations` and `stageAgentRuns`: the client composes
 *   them from several resources, so the encoders must invert that.
 * For these, either share fixture state between `stubAgentic` and
 * `recordAgenticWrites` (so a decoder can diff the PUTs against the served
 * fixtures and rebuild the domain payload), or move the assertions to tests
 * of the REST functions.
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
