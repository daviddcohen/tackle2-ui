import type { TFunction } from "i18next";

import {
  CurrentStage,
  PlanRun,
  RUN_STATUS_ATTENTION_ORDER,
  getCurrentStage,
  isTerminalRunPhase,
  planRunDurationSeconds,
  runStatusAttentionRank,
} from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { Archetype } from "@app/api/models";
import { FilterType } from "@app/components/FilterToolbar";
import { FilterCategory } from "@app/components/FilterToolbar/FilterToolbar";
import { universalComparator } from "@app/utils/utils";

import { planRunsFilterKeys } from "../plan-runs/plan-runs-paths";

import { statusPresentation } from "./agentic-status";

export interface PlanRunRow {
  id: string;
  run: PlanRun;
  /** The stage that the run is at, or failed at. */
  currentStage?: CurrentStage;
}

/** The table leaves out the column and the filters of its own scope. */
export type PlanRunsScope = "application" | "plan";

export type PlanRunSortColumn =
  "name" | "application" | "plan" | "status" | "started" | "duration";

const timeOf = (instant: string | undefined) =>
  (instant != null ? Date.parse(instant) : NaN) || 0;

/** The table's sort is stable, so runs that tie in a column keep this order. */
export const planRunRows = (runs: readonly PlanRun[]): PlanRunRow[] =>
  runs
    .map((run) => ({
      id: run.name,
      run,
      currentStage: getCurrentStage(run),
    }))
    .sort(
      (a, b) =>
        universalComparator(a.run.application?.name, b.run.application?.name) ||
        timeOf(b.run.createdAt) - timeOf(a.run.createdAt) ||
        universalComparator(a.id, b.id)
    );

/**
 * The controller sets the start time when it accepts a run, before any stage
 * runs. A canceled run that reports no stages may have started.
 */
export const isNotStarted = (run: Pick<PlanRun, "status" | "stageRuns">) =>
  run.status === "Pending" ||
  (run.status === "Canceled" &&
    run.stageRuns.length > 0 &&
    run.stageRuns.every((stageRun) => stageRun.status === "Pending"));

/**
 * A run that never started pushed no commits, so its confirmations do not
 * mention them.
 */
export const isNeverStarted = (
  run: Pick<PlanRun, "status" | "startedAt" | "stageRuns">
) =>
  isNotStarted(run) ||
  (isTerminalRunPhase(run.status) && run.startedAt == null);

/** Rows without a duration sort last in both directions. */
export const durationSortValue = (
  seconds: number | undefined,
  direction: "asc" | "desc"
) => seconds ?? (direction === "asc" ? Number.MAX_SAFE_INTEGER : 0);

export const planRunSortValues = (
  row: PlanRunRow,
  direction: "asc" | "desc"
): Record<PlanRunSortColumn, string | number> => ({
  name: row.run.name,
  application: row.run.application?.name ?? "",
  plan: row.run.plan.name,
  status: runStatusAttentionRank(row.run.status),
  started: timeOf(row.run.startedAt ?? row.run.createdAt),
  duration: durationSortValue(
    isNotStarted(row.run) ? undefined : planRunDurationSeconds(row.run),
    direction
  ),
});

const optionsOf = (entries: [string, string][]) =>
  [...new Map(entries)]
    .map(([value, label]) => ({ value, label }))
    .sort((a, b) => a.label.localeCompare(b.label));

export const runFilterCategories = <TRow extends { run: PlanRun }>(
  t: TFunction,
  rows: readonly TRow[]
): Record<"name" | "application" | "plan", FilterCategory<TRow, string>> => ({
  name: {
    categoryKey: planRunsFilterKeys.name,
    title: t("terms.name"),
    type: FilterType.search,
    placeholderText: t("agentic.planRunsTable.filterByName"),
    getItemValue: (row) => row.run.name,
  },
  application: {
    categoryKey: planRunsFilterKeys.application,
    title: t("terms.application"),
    type: FilterType.multiselect,
    placeholderText: t("agentic.planRunsTable.filterByApplication"),
    selectOptions: optionsOf(
      rows.flatMap(({ run: { application } }) =>
        application != null ? [[String(application.id), application.name]] : []
      )
    ),
    matcher: (filter, row) => String(row.run.application?.id) === filter,
  },
  plan: {
    categoryKey: planRunsFilterKeys.plan,
    title: t("agentic.entity.migrationPlan"),
    type: FilterType.multiselect,
    placeholderText: t("agentic.planRunsTable.filterByMigrationPlan"),
    selectOptions: optionsOf(
      rows.map((row) => [String(row.run.plan.id), row.run.plan.name])
    ),
    matcher: (filter, row) => String(row.run.plan.id) === filter,
  },
});

export interface ArchetypeFilterSource {
  /** Undefined when the archetypes could not be read. No run matches then. */
  archetypes?: Pick<Archetype, "id" | "name" | "applications">[];
  selected: readonly string[];
}

const archetypesByApplication = (
  archetypes: Pick<Archetype, "id" | "name" | "applications">[]
) => {
  const byApplication = new Map<number, { id: number; name: string }[]>();
  for (const { id, name, applications } of archetypes) {
    for (const application of applications ?? []) {
      byApplication.set(application.id, [
        ...(byApplication.get(application.id) ?? []),
        { id, name },
      ]);
    }
  }
  return byApplication;
};

/**
 * A selected archetype stays an option even when no run matches it, so that
 * its chip can be removed.
 */
const archetypeCategory = (
  t: TFunction,
  rows: readonly PlanRunRow[],
  { archetypes, selected }: ArchetypeFilterSource
): FilterCategory<PlanRunRow, string> => {
  const byApplication = archetypesByApplication(archetypes ?? []);
  const archetypesOf = (row: PlanRunRow) =>
    row.run.application != null
      ? (byApplication.get(row.run.application.id) ?? [])
      : [];
  const options = new Map<string, string>(
    rows.flatMap((row) =>
      archetypesOf(row).map(({ id, name }): [string, string] => [
        String(id),
        name,
      ])
    )
  );
  for (const value of selected) {
    if (!options.has(value)) {
      options.set(
        value,
        archetypes?.find(({ id }) => String(id) === value)?.name ?? `#${value}`
      );
    }
  }
  return {
    categoryKey: planRunsFilterKeys.archetype,
    title: t("terms.archetype"),
    type: FilterType.multiselect,
    placeholderText: t("agentic.planRunsTable.filterByArchetype"),
    selectOptions: optionsOf([...options]),
    matcher: (filter, row) =>
      archetypesOf(row).some(({ id }) => String(id) === filter),
  };
};

export const planRunFilterCategories = (
  t: TFunction,
  rows: readonly PlanRunRow[],
  scope?: PlanRunsScope,
  archetypeFilter?: ArchetypeFilterSource
): FilterCategory<PlanRunRow, string>[] => {
  const { name, application, plan } = runFilterCategories(t, rows);
  const categories: (FilterCategory<PlanRunRow, string> | false)[] = [
    name,
    {
      categoryKey: planRunsFilterKeys.status,
      title: t("terms.status"),
      type: FilterType.multiselect,
      placeholderText: t("agentic.planRunsTable.filterByStatus"),
      selectOptions: RUN_STATUS_ATTENTION_ORDER.filter(
        (status) =>
          (status === "AwaitingApproval"
            ? capabilities.stageApproval
            : status === "Canceled"
              ? capabilities.runCancel
              : true) || rows.some((row) => row.run.status === status)
      ).map((status) => ({
        value: status,
        label: t(statusPresentation.run[status].labelKey),
      })),
      matcher: (filter, row) => row.run.status === filter,
    },
    scope !== "application" && application,
    scope !== "application" &&
      archetypeFilter != null &&
      archetypeCategory(t, rows, archetypeFilter),
    scope !== "plan" && plan,
    {
      categoryKey: planRunsFilterKeys.stage,
      title: t("terms.stage"),
      type: FilterType.multiselect,
      placeholderText: t("agentic.planRunsTable.filterByStage"),
      selectOptions: optionsOf(
        rows.flatMap((row) =>
          row.currentStage != null
            ? [
                [
                  row.currentStage.stageRun.name,
                  row.currentStage.stageRun.name,
                ] as [string, string],
              ]
            : []
        )
      ),
      matcher: (filter, row) => row.currentStage?.stageRun.name === filter,
    },
  ];
  return categories.filter(
    (category): category is FilterCategory<PlanRunRow, string> =>
      category !== false
  );
};
