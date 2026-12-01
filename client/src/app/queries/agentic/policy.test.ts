import {
  ApplicationMigrationMap,
  ApplicationMigrationView,
  PlanRun,
  RunStatus,
} from "@app/agentic";

import {
  POLL_AWAITING_DECISION_MS,
  POLL_FAST_MS,
  POLL_RUN_MS,
  READINESS_PENDING_MS,
  isUsableId,
  migrationsPollInterval,
  planRunsPollInterval,
  readinessPollInterval,
} from ".";

describe("agentic query policy", () => {
  it("only enables detail queries for usable ids", () => {
    expect(isUsableId("2")).toBe(true);
    expect(isUsableId("java-ee-to-quarkus")).toBe(true);
    [undefined, null, "", " ", "NaN", "undefined", "null"].forEach((id) =>
      expect(isUsableId(id)).toBe(false)
    );
  });
});

const run = (id: string, status: RunStatus): PlanRun => ({
  id,
  name: `Run #${id}`,
  planId: "1",
  planName: "Plan",
  applications: [],
  status,
  targetBranch: "main",
  startedAt: "2026-10-01T09:00:00Z",
  stageRuns: [],
});

describe("planRunsPollInterval", () => {
  it.each<[string, RunStatus[], number | false]>([
    ["no runs", [], false],
    ["only settled runs", ["Succeeded", "Failed"], false],
    ["a pending run", ["Pending"], POLL_RUN_MS],
    ["a running run", ["Running"], POLL_RUN_MS],
    ["a running run among settled ones", ["Succeeded", "Running"], POLL_RUN_MS],
    [
      "only runs that wait for a decision",
      ["AwaitingApproval", "AwaitingApproval"],
      POLL_AWAITING_DECISION_MS,
    ],
    [
      "a waiting run and settled ones",
      ["AwaitingApproval", "Failed"],
      POLL_AWAITING_DECISION_MS,
    ],
    [
      "a waiting run and one that progresses",
      ["AwaitingApproval", "Running"],
      POLL_RUN_MS,
    ],
  ])("polls %s at %p", (_case, statuses, expected) => {
    expect(
      planRunsPollInterval(
        statuses.map((status, index) => run(String(index), status))
      )
    ).toBe(expected);
  });
});

const migration = (
  runPhase: RunStatus | undefined,
  intervention: ApplicationMigrationView["intervention"] = "none"
): ApplicationMigrationView => ({
  configured: true,
  intervention,
  stages: [],
  ...(runPhase != null ? { runPhase } : {}),
});

const map = (views: ApplicationMigrationView[]): ApplicationMigrationMap =>
  Object.fromEntries(views.map((view, index) => [index + 1, view]));

describe("migrationsPollInterval", () => {
  it.each<[string, ApplicationMigrationMap | undefined, number | false]>([
    ["no answer yet", undefined, false],
    ["no applications", {}, false],
    ["applications that never ran", map([migration(undefined)]), false],
    [
      "only settled runs",
      map([migration("Succeeded"), migration("Failed")]),
      false,
    ],
    ["a pending run", map([migration("Pending")]), POLL_FAST_MS],
    [
      "one running application among many settled or idle ones",
      map([
        ...Array.from({ length: 50 }, () => migration("Succeeded")),
        ...Array.from({ length: 50 }, () => migration(undefined)),
        migration("Running"),
      ]),
      POLL_FAST_MS,
    ],
    [
      "only runs that wait for a decision",
      map([
        migration("AwaitingApproval", "actionRequired"),
        migration("Succeeded"),
      ]),
      POLL_AWAITING_DECISION_MS,
    ],
    [
      "a waiting run and one that progresses",
      map([
        migration("AwaitingApproval", "actionRequired"),
        migration("Running"),
      ]),
      POLL_FAST_MS,
    ],
    [
      "an active run without a pending decision",
      map([migration("AwaitingApproval", "none")]),
      POLL_FAST_MS,
    ],
  ])("polls %s at %p", (_case, migrations, expected) => {
    expect(migrationsPollInterval(migrations)).toBe(expected);
  });
});

describe("readinessPollInterval", () => {
  it.each<
    [string, Parameters<typeof readinessPollInterval>[0], number | false]
  >([
    ["nothing read yet", undefined, false],
    ["no objects", [], false],
    ["objects not reported yet", [{}, undefined], false],
    ["only Ready objects", [{ readiness: { ready: true } }], false],
    [
      "a not Ready object among Ready ones",
      [{ readiness: { ready: true } }, { readiness: { ready: false } }],
      POLL_FAST_MS,
    ],
    [
      "a collection whose image is being read",
      [{ isEnumerating: true }],
      POLL_FAST_MS,
    ],
  ])("%s", (_name, items, expected) => {
    expect(readinessPollInterval(items)).toBe(expected);
  });

  describe("a spec the controller has not reported on yet", () => {
    beforeEach(() => {
      jest.useFakeTimers();
    });
    afterEach(() => {
      jest.useRealTimers();
    });

    it("is read again until the controller reports, for a bounded time", () => {
      // Read just after an edit: the Ready condition is for generation 1.
      const edited = [
        { readiness: { ready: true } },
        { readinessPending: "uid-1@2" },
      ];
      expect(readinessPollInterval(edited)).toBe(POLL_FAST_MS);
      jest.advanceTimersByTime(READINESS_PENDING_MS - 1000);
      expect(readinessPollInterval(edited)).toBe(POLL_FAST_MS);

      // A controller that never reports does not keep it read forever.
      jest.advanceTimersByTime(1000);
      expect(readinessPollInterval(edited)).toBe(false);

      // The next edit is waited for again.
      expect(readinessPollInterval([{ readinessPending: "uid-1@3" }])).toBe(
        POLL_FAST_MS
      );
    });
  });
});
