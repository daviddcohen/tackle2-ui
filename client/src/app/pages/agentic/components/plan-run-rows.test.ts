import { PlanRun } from "@app/agentic";
import { IMultiselectFilterCategory } from "@app/components/FilterToolbar/FilterToolbar";
import { withCapabilities } from "@app/test-config/capabilities";
import { englishT } from "@app/test-config/english-i18n";
import { universalComparator } from "@app/utils/utils";

import {
  PlanRunRow,
  planRunFilterCategories,
  planRunRows,
  planRunSortValues,
} from "./plan-run-rows";

const t = englishT as never;

/** A plan run named `name`, Running on Customer Management unless given. */
const run = (name: string, overrides: Partial<PlanRun> = {}): PlanRun => ({
  name,
  plan: { id: "spring-boot-to-quarkus", name: "Spring Boot to Quarkus" },
  application: { id: 1, name: "Customer Management" },
  status: "Running",
  createdAt: "2026-12-08T10:00:00Z",
  startedAt: "2026-12-08T10:01:00Z",
  stageRuns: [],
  ...overrides,
});

/** The options the filter `key` offers on these runs. */
const optionsOf = (key: string, runs: PlanRun[]) =>
  (
    planRunFilterCategories(t, planRunRows(runs)).find(
      ({ categoryKey }) => categoryKey === key
    ) as IMultiselectFilterCategory<PlanRunRow, string>
  ).selectOptions;

describe("planRunSortValues", () => {
  // As the table sorts: its comparator over the sort values.
  const sorted = (
    runs: PlanRun[],
    column: "status" | "duration",
    direction: "asc" | "desc"
  ) =>
    planRunRows(runs)
      .map((row) => ({ row, value: planRunSortValues(row, direction)[column] }))
      .sort(
        (a, b) =>
          (direction === "asc" ? 1 : -1) *
          universalComparator(a.value, b.value, "en")
      )
      .map(({ row }) => row.id);

  it("sorts by status in attention order, then by application", () => {
    expect(
      sorted(
        [
          run("succeeded", { status: "Succeeded" }),
          run("pending", { status: "Pending" }),
          run("running-b", {
            application: { id: 2, name: "Order Service" },
          }),
          run("running-a"),
          run("failed", { status: "Failed" }),
          run("waiting", { status: "AwaitingApproval" }),
          run("unknown", { status: "Paused" as never }),
          run("canceled", { status: "Canceled" }),
        ],
        "status",
        "asc"
      )
    ).toEqual([
      "waiting",
      "failed",
      "running-a",
      "running-b",
      "pending",
      "succeeded",
      "canceled",
      "unknown",
    ]);
  });

  it("sorts runs without a duration last by Duration in both directions", () => {
    const runs = [
      run("pending", { status: "Pending", startedAt: undefined }),
      run("short", {
        status: "Succeeded",
        startedAt: "2026-12-08T10:00:00Z",
        completedAt: "2026-12-08T10:05:00Z",
      }),
      run("long", {
        status: "Succeeded",
        startedAt: "2026-12-08T10:00:00Z",
        completedAt: "2026-12-08T11:00:00Z",
      }),
    ];
    expect(sorted(runs, "duration", "asc")).toEqual([
      "short",
      "long",
      "pending",
    ]);
    expect(sorted(runs, "duration", "desc")).toEqual([
      "long",
      "short",
      "pending",
    ]);
  });
});

describe("planRunFilterCategories", () => {
  it("offers Action required only where stage approvals are served", () => {
    const statuses = () =>
      optionsOf("status", [run("a")]).map(({ value }) => value);
    expect(statuses()).toContain("AwaitingApproval");
    withCapabilities({ stageApproval: false });
    expect(statuses()).not.toContain("AwaitingApproval");
  });
});
