import * as React from "react";
import { uniqBy } from "lodash-es";
import { useTranslation } from "react-i18next";

import {
  FilterType,
  IMultiselectFilterCategory,
} from "@app/components/FilterToolbar";
import { useLocalTableControls } from "@app/hooks/table-controls";
import { universalComparator } from "@app/utils/utils";

import { RunRow, runRowPlace } from "./run-rows";

/** "place" is no column: in that order, no header shows as sorted. */
type RunColumn = "name" | "archetypes" | "migrationPlan" | "place";

/** The rows with a plan first, then those without, then those blocked. */
const planSortValue = ({ status, plan }: RunRow) =>
  status === "blocked" ? "2" : plan != null ? `0 ${plan.name}` : "1";

const INITIAL_SORT = { columnKey: "place", direction: "asc" } as const;

/** The table controls of the Run migration plan wizard's applications. */
export const useRunTable = ({
  rows,
  isShown,
  showsCheckboxes,
  showsArchetypes,
  showsMigrationPlan,
  hasPlanFilter,
  opensOnPlanRows,
}: {
  rows: RunRow[];
  isShown: boolean;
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
    // Only the columns shown: the table counts its columns from these.
  } as Record<RunColumn, string>;

  const archetypeOptions = uniqBy(
    rows.flatMap(({ archetypes }) => archetypes),
    "id"
  )
    .sort((a, b) => universalComparator(a.name, b.name))
    .map(({ id, name }) => ({ value: String(id), label: name }));

  const multiselect = {
    type: FilterType.multiselect,
    logicOperator: "OR",
  } as const;
  /** The toolbar has a checkbox select for each. */
  const filterCategories: IMultiselectFilterCategory<RunRow, string>[] = [
    ...(hasPlanFilter
      ? [
          {
            ...multiselect,
            categoryKey: "targetProfile",
            title: t("agentic.runWizard.targetProfile"),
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
    ...(archetypeOptions.length > 0
      ? [
          {
            ...multiselect,
            categoryKey: "archetype",
            title: t("terms.archetype"),
            selectOptions: archetypeOptions,
            matcher: (value: string, row: RunRow) =>
              row.archetypes.some(({ id }) => String(id) === value),
          },
        ]
      : []),
  ];

  // Each row's place when the table was last put in order, so that a row stays
  // where it is while the user chooses its plan or types the branch.
  const [places, setPlaces] = React.useState<ReadonlyMap<number, number>>();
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
    sortableColumns: ["name", "migrationPlan"],
    initialSort: INITIAL_SORT,
    getSortValues: (row) => ({
      name: row.name,
      migrationPlan: planSortValue(row),
      place: places?.get(row.id) ?? runRowPlace(row),
    }),
    ...(opensOnPlanRows
      ? { initialFilterValues: { targetProfile: ["uses"] } }
      : {}),
    filterCategories,
  });
  const { filterState, sortState, paginationState } = tableControls;
  if (isShown && places == null) {
    setPlaces(new Map(rows.map((row) => [row.id, runRowPlace(row)])));
  }
  const isFiltered = Object.values(filterState.filterValues).some(
    (values) => values != null && values.length > 0
  );
  /**
   * Puts the table in order again, by the plans the rows have now. Going to
   * another page must not: rows without a plan would move up to a page the user
   * has left.
   */
  const putInOrder = () => setPlaces(undefined);
  /** Filters the rows, from the first page. */
  const setFilterValues: typeof filterState.setFilterValues = (values) => {
    filterState.setFilterValues(values);
    paginationState.setPageNumber(1);
    putInOrder();
  };
  /** Every row, in the order the table opens in, from the first page. */
  const showFromTop = () => {
    setFilterValues({});
    sortState.setActiveSort(INITIAL_SORT);
  };
  return {
    tableControls,
    filterCategories,
    setFilterValues,
    isFiltered,
    putInOrder,
    showFromTop,
  };
};
