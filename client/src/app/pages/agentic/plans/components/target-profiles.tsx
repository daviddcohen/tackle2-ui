import * as React from "react";
import type { TFunction } from "i18next";
import { Trans, useTranslation } from "react-i18next";
import { Link, generatePath } from "react-router";
import { Toolbar, ToolbarContent, ToolbarItem } from "@patternfly/react-core";
import { Table, Tbody, Td, Th, Thead, Tr } from "@patternfly/react-table";

import { TablePersistenceKeyPrefix } from "@app/Constants";
import { DevPaths } from "@app/Paths";
import {
  ApplicationMigrationPath,
  EntityId,
  EntityRef,
  HubRef,
  MigrationPath,
} from "@app/agentic";
import { EmptyTextMessage } from "@app/components/EmptyTextMessage";
import { FilterToolbar, FilterType } from "@app/components/FilterToolbar";
import { NoDataEmptyState } from "@app/components/NoDataEmptyState";
import { SimplePagination } from "@app/components/SimplePagination";
import {
  ConditionalTableBody,
  TableHeaderContentWithControls,
  TableRowContentWithControls,
} from "@app/components/TableControls";
import {
  useLocalTableControlDerivedState,
  useTableControlProps,
  useTableControlState,
} from "@app/hooks/table-controls";
import { CountLink } from "@app/pages/agentic/components/count-link";
import { TransLink, TransText } from "@app/pages/agentic/components/trans-text";
import { planTargetProfilesPath } from "@app/pages/agentic/paths";
import { targetProfilePath } from "@app/pages/archetypes/paths";

/**
 * Profile names repeat across archetypes, so a target profile is always named
 * with its archetype.
 */
export const targetProfileName = (
  t: TFunction,
  profile: { name: string },
  archetype: { name: string }
) =>
  t("agentic.skill.targetProfileOption", {
    profile: profile.name,
    archetype: archetype.name,
  });

/**
 * One span holds both names, so that a table cell keeps them together on a
 * narrow screen.
 */
export const TargetProfileLink: React.FC<{
  archetype: HubRef;
  targetProfile: HubRef;
}> = ({ archetype, targetProfile }) => {
  const { t } = useTranslation();
  return (
    <span>
      <Trans
        t={t}
        i18nKey="agentic.skill.targetProfileLink"
        components={{
          profileLink: (
            <TransLink
              to={targetProfilePath(archetype.id, targetProfile.id)}
              text={targetProfile.name}
            />
          ),
          archetype: <TransText text={archetype.name} />,
        }}
      />
    </span>
  );
};

export const TargetProfileCount: React.FC<{
  planId: EntityId;
  /**
   * Undefined when the Hub did not report them, which is not the same as none.
   */
  migrationPaths: MigrationPath[] | undefined;
  /** The plan page selects its tab in place, so that focus can move to it. */
  onOpenTab?: () => void;
}> = ({ planId, migrationPaths, onOpenTab }) => {
  const { t } = useTranslation();
  if (migrationPaths == null) {
    return <EmptyTextMessage message={t("agentic.common.unavailable")} />;
  }
  if (migrationPaths.length === 0) {
    return <EmptyTextMessage message={t("terms.notAssigned")} />;
  }
  if (migrationPaths.length === 1) {
    const [{ archetype, targetProfile }] = migrationPaths;
    return (
      <TargetProfileLink archetype={archetype} targetProfile={targetProfile} />
    );
  }
  return (
    <CountLink
      to={planTargetProfilesPath(planId)}
      onClick={
        onOpenTab == null
          ? undefined
          : (event) => {
              // A click with a modifier key opens the link as the browser
              // would.
              if (
                event.button !== 0 ||
                event.metaKey ||
                event.ctrlKey ||
                event.shiftKey ||
                event.altKey
              ) {
                return;
              }
              event.preventDefault();
              onOpenTab();
            }
      }
    >
      {t("message.targetProfileCount", { count: migrationPaths.length })}
    </CountLink>
  );
};

interface TargetProfileRow {
  id: string;
  archetype: HubRef;
  targetProfile: HubRef;
  plan?: EntityRef;
}

type TargetProfileColumn = "targetProfile" | "archetype" | "plan";

const PAGE_SIZE = 10;

export const TargetProfilesTable: React.FC<{
  migrationPaths: ApplicationMigrationPath[];
  withPlan?: boolean;
  /** The prefix of the URL parameters, which must be unique on the page. */
  persistenceKeyPrefix?: TablePersistenceKeyPrefix;
  idPrefix?: string;
  isCompact?: boolean;
}> = ({
  migrationPaths,
  withPlan = false,
  persistenceKeyPrefix = TablePersistenceKeyPrefix.planTargetProfiles,
  idPrefix = "plan-target-profiles-table",
  isCompact = false,
}) => {
  const { t } = useTranslation();
  const rows = React.useMemo<TargetProfileRow[]>(
    () =>
      migrationPaths.map(({ archetype, targetProfile, plan }) => ({
        id: `${archetype.id}-${targetProfile.id}`,
        archetype,
        targetProfile,
        plan,
      })),
    [migrationPaths]
  );
  const archetypeNames = React.useMemo(
    () =>
      new Map(
        rows.map(({ archetype }) => [String(archetype.id), archetype.name])
      ),
    [rows]
  );

  // The table controls are composed here, because the options of the Archetype
  // filter depend on the values in the URL.
  const controlArgs = {
    persistTo: "urlParams" as const,
    persistenceKeyPrefix,
    tableName: idPrefix,
    idProperty: "id" as const,
    items: rows,
    columnNames: {
      targetProfile: t("terms.targetProfile"),
      archetype: t("terms.archetype"),
      ...(withPlan ? { plan: t("agentic.entity.migrationPlan") } : {}),
    } as Record<TargetProfileColumn, string>,
    isFilterEnabled: true as const,
    // The state does not use the categories. The derived state and the toolbar
    // get them below.
    filterCategories: [],
    isSortEnabled: true as const,
    sortableColumns: [
      "targetProfile",
      "archetype",
      ...(withPlan ? ["plan"] : []),
    ] as TargetProfileColumn[],
    initialSort: {
      columnKey: "archetype" as const,
      direction: "asc" as const,
    },
    isPaginationEnabled: true as const,
    initialItemsPerPage: PAGE_SIZE,
  };
  const controlState = useTableControlState(controlArgs);
  const archetypeFilter =
    controlState.filterState.filterValues["archetype"] ?? [];
  // An old link can name an archetype that no longer uses the plan. It still
  // gets a chip, so that the user can clear it.
  const archetypeOptions = [
    ...archetypeNames,
    ...archetypeFilter
      .filter((value) => !archetypeNames.has(value))
      .map((value): [string, string] => [value, value]),
  ]
    .map(([value, label]) => ({ value, label }))
    .sort((a, b) => a.label.localeCompare(b.label));
  const filterCategories = [
    {
      categoryKey: "targetProfile",
      title: t("terms.targetProfile"),
      type: FilterType.search,
      placeholderText: t("agentic.plan.filterByName"),
      getItemValue: (row: TargetProfileRow) => row.targetProfile.name,
    },
    {
      categoryKey: "archetype",
      title: t("terms.archetype"),
      type: FilterType.multiselect,
      placeholderText: t("agentic.planDetail.filterByArchetype"),
      selectOptions: archetypeOptions,
      matcher: (filter: string, row: TargetProfileRow) =>
        String(row.archetype.id) === filter,
    },
  ];
  const derivedState = useLocalTableControlDerivedState({
    ...controlArgs,
    ...controlState,
    filterCategories,
    getSortValues: ({ archetype, targetProfile, plan }: TargetProfileRow) => ({
      targetProfile: targetProfile.name,
      archetype: archetype.name,
      plan: plan?.name ?? "",
    }),
  });
  const tableControls = useTableControlProps({
    ...controlArgs,
    ...controlState,
    ...derivedState,
    ...controlState.columnState,
    filterCategories,
  });
  const {
    currentPageItems,
    numRenderedColumns,
    propHelpers: {
      toolbarProps,
      filterToolbarProps,
      paginationToolbarItemProps,
      paginationProps,
      tableProps,
      getThProps,
      getTrProps,
      getTdProps,
    },
  } = tableControls;

  return (
    // One block keeps a flex parent from adding gaps between the toolbar, the
    // table and the pagination.
    <div>
      <Toolbar
        {...toolbarProps}
        numberOfFiltersText={(count) =>
          t("agentic.common.filtersApplied", { count })
        }
      >
        <ToolbarContent>
          <FilterToolbar {...filterToolbarProps} breakpoint="lg" />
          <ToolbarItem {...paginationToolbarItemProps}>
            <SimplePagination
              idPrefix={idPrefix}
              isTop
              paginationAriaLabel={t("agentic.common.paginationTop", {
                name: t("terms.targetProfiles"),
              })}
              paginationProps={paginationProps}
            />
          </ToolbarItem>
        </ToolbarContent>
      </Toolbar>
      <Table
        {...tableProps}
        variant={isCompact ? "compact" : undefined}
        aria-label={t("terms.targetProfiles")}
      >
        <Thead>
          <Tr>
            <TableHeaderContentWithControls {...tableControls}>
              <Th
                {...getThProps({ columnKey: "targetProfile" })}
                width={withPlan ? 40 : 50}
              />
              <Th {...getThProps({ columnKey: "archetype" })} />
              {withPlan && <Th {...getThProps({ columnKey: "plan" })} />}
            </TableHeaderContentWithControls>
          </Tr>
        </Thead>
        <ConditionalTableBody
          isNoData={currentPageItems.length === 0}
          noDataEmptyState={
            <NoDataEmptyState
              title={t("message.noResultsFoundTitle")}
              description={t("message.noResultsFoundBody")}
            />
          }
          numRenderedColumns={numRenderedColumns}
        >
          <Tbody>
            {currentPageItems.map((row, rowIndex) => (
              <Tr key={row.id} {...getTrProps({ item: row })}>
                <TableRowContentWithControls
                  {...tableControls}
                  item={row}
                  rowIndex={rowIndex}
                >
                  <Td {...getTdProps({ columnKey: "targetProfile" })}>
                    <Link
                      to={targetProfilePath(
                        row.archetype.id,
                        row.targetProfile.id
                      )}
                    >
                      {row.targetProfile.name}
                    </Link>
                  </Td>
                  <Td {...getTdProps({ columnKey: "archetype" })}>
                    {row.archetype.name}
                  </Td>
                  {withPlan && (
                    <Td {...getTdProps({ columnKey: "plan" })}>
                      {row.plan != null ? (
                        <Link
                          to={generatePath(DevPaths.migrationPlanDetails, {
                            planId: String(row.plan.id),
                          })}
                        >
                          {row.plan.name}
                        </Link>
                      ) : (
                        <EmptyTextMessage message={t("terms.notAssigned")} />
                      )}
                    </Td>
                  )}
                </TableRowContentWithControls>
              </Tr>
            ))}
          </Tbody>
        </ConditionalTableBody>
      </Table>
      <SimplePagination
        idPrefix={idPrefix}
        isTop={false}
        paginationAriaLabel={t("agentic.common.paginationBottom", {
          name: t("terms.targetProfiles"),
        })}
        paginationProps={paginationProps}
      />
    </div>
  );
};
