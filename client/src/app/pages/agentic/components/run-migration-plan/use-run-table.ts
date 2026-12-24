import { uniqBy } from "lodash-es";
import { useTranslation } from "react-i18next";

import { FilterCategory, FilterType } from "@app/components/FilterToolbar";
import { useLocalTableControls } from "@app/hooks/table-controls";
import { universalComparator } from "@app/utils/utils";

import { runRowPresentation } from "./run-row-status";
import { RUN_ROW_STATUSES, RunRow, runRowStatuses } from "./run-rows";

type RunColumn = "name" | "archetypes" | "migrationPlan" | "status";

/** The rows with a plan first, then those without, then those blocked. */
const planSortValue = ({ status, plan }: RunRow) =>
  status === "blocked" ? "2" : plan != null ? `0 ${plan.name}` : "1";

const INITIAL_SORT = { columnKey: "status", direction: "asc" } as const;

/** The table controls of the Run migration plan wizard's applications. */
export const useRunTable = ({
  rows,
  isPlanPerRow,
  sortRankOf,
  showsCheckboxes,
  showsArchetypes,
  showsMigrationPlan,
  hasPlanFilter,
  opensOnPlanRows,
}: {
  rows: RunRow[];
  isPlanPerRow: boolean;
  /** A row's place in the order the table opens in. */
  sortRankOf: (row: RunRow) => number;
  showsCheckboxes: boolean;
  showsArchetypes: boolean;
  showsMigrationPlan: boolean;
  /** A filter for the applications whose target profiles lead to the plan. */
  hasPlanFilter: boolean;
  /** The table opens with that filter on. */
  opensOnPlanRows: boolean;
}) => {
  const { t } = useTranslation();
  const columnNames = {
    name: t("terms.application"),
    ...(showsArchetypes ? { archetypes: t("terms.archetypes") } : {}),
    ...(showsMigrationPlan
      ? { migrationPlan: t("agentic.entity.migrationPlan") }
      : {}),
    status: t("terms.status"),
    // Only the columns shown: the table counts its columns from these.
  } as Record<RunColumn, string>;

  const archetypeOptions = uniqBy(
    rows.flatMap(({ archetypes }) => archetypes),
    "id"
  )
    .sort((a, b) => universalComparator(a.name, b.name))
    .map(({ id, name }) => ({ value: String(id), label: name }));
  // Only the statuses some row has.
  const presentStatuses = new Set(rows.flatMap(runRowStatuses));
  const statusOptions = RUN_ROW_STATUSES.filter((value) =>
    presentStatuses.has(value)
  ).map((value) => ({
    value,
    label: t(runRowPresentation(value, isPlanPerRow).labelKey),
  }));

  const filterByText = (what: string) =>
    `${t("actions.filterBy", { what: what.toLowerCase() })}...`;
  // One width, with or without values chosen, keeps the toolbar's pagination
  // on its first line at 1440.
  const multiselect = {
    type: FilterType.multiselect,
    logicOperator: "OR",
    widths: { default: "13rem" },
  } as const;
  const filterCategories: FilterCategory<RunRow, string>[] = [
    {
      ...multiselect,
      categoryKey: "archetype",
      title: t("terms.archetype"),
      placeholderText: filterByText(t("terms.archetype")),
      selectOptions: archetypeOptions,
      matcher: (value: string, row: RunRow) =>
        row.archetypes.some(({ id }) => String(id) === value),
    },
    {
      ...multiselect,
      categoryKey: "status",
      title: t("terms.status"),
      placeholderText: filterByText(t("terms.status")),
      selectOptions: statusOptions,
      matcher: (value: string, row: RunRow) =>
        runRowStatuses(row).some((status) => status === value),
    },
    ...(hasPlanFilter
      ? [
          {
            ...multiselect,
            categoryKey: "targetProfile",
            title: t("agentic.runWizard.targetProfile"),
            placeholderText: filterByText(t("agentic.runWizard.targetProfile")),
            selectOptions: [
              { value: "uses", label: t("agentic.runWizard.usesThisPlan") },
              { value: "none", label: t("terms.none") },
            ],
            matcher: (value: string, { targetProfile }: RunRow) =>
              targetProfile != null &&
              (value === "none") === (targetProfile.candidates.length === 0),
          },
        ]
      : []),
    {
      categoryKey: "name",
      title: t("terms.name"),
      type: FilterType.search,
      placeholderText: filterByText(t("terms.name")),
      getItemValue: (row) => row.name,
    },
  ];

  const tableControls = useLocalTableControls({
    tableName: "run-migration-plan-applications",
    variant: "compact",
    idProperty: "id",
    dataNameProperty: "name",
    items: rows,
    columnNames,
    isFilterEnabled: true,
    isSortEnabled: true,
    isPaginationEnabled: true,
    isSelectionEnabled: showsCheckboxes,
    initialItemsPerPage: 10,
    // Then by name: rows come in name order and the sort keeps it.
    sortableColumns: ["name", "migrationPlan", "status"],
    initialSort: INITIAL_SORT,
    getSortValues: (row) => ({
      name: row.name,
      migrationPlan: planSortValue(row),
      status: sortRankOf(row),
    }),
    ...(opensOnPlanRows
      ? { initialFilterValues: { targetProfile: ["uses"] } }
      : {}),
    filterCategories,
  });
  const isFiltered = Object.values(tableControls.filterState.filterValues).some(
    (values) => values != null && values.length > 0
  );
  /** Every row, in the order the table opens in, from the first page. */
  const showFromTop = () => {
    tableControls.filterState.setFilterValues({});
    tableControls.sortState.setActiveSort(INITIAL_SORT);
    tableControls.paginationState.setPageNumber(1);
  };
  return { tableControls, isFiltered, showFromTop };
};
