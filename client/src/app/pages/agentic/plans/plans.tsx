import * as React from "react";
import { useTranslation } from "react-i18next";
import {
  Button,
  ButtonVariant,
  PageSection,
  Toolbar,
  ToolbarContent,
  ToolbarGroup,
  ToolbarItem,
} from "@patternfly/react-core";
import spacing from "@patternfly/react-styles/css/utilities/Spacing/spacing";
import {
  ActionsColumn,
  Table,
  Tbody,
  Td,
  Th,
  Thead,
  Tr,
} from "@patternfly/react-table";

import { TablePersistenceKeyPrefix } from "@app/Constants";
import { MigrationPlan, getPlanConfigurationChecks } from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { useHasSomeScopes } from "@app/auth";
import {
  FilterCategory,
  FilterToolbar,
  FilterType,
} from "@app/components/FilterToolbar";
import { NoDataEmptyState } from "@app/components/NoDataEmptyState";
import { PageHeader } from "@app/components/PageHeader";
import { SimplePagination } from "@app/components/SimplePagination";
import {
  ConditionalTableBody,
  TableHeaderContentWithControls,
  TableRowContentWithControls,
} from "@app/components/TableControls";
import {
  AgenticFetchAlert,
  AgenticFetchError,
} from "@app/components/agentic-fetch-error";
import { rowActionsToggle } from "@app/components/row-actions-toggle";
import { useLocalTableControls } from "@app/hooks/table-controls";
import { rowActionsFocusProps } from "@app/pages/agentic/components/menu-return-focus";
import { useFetchMigrationPlans } from "@app/queries/agentic";
import { agenticWorkflowsWriteScopes } from "@app/scopes";

import { useRunMigrationPlanDialog } from "../components/run-migration-plan/run-migration-plan-dialog";

import { useDeletePlanDialog } from "./components/plan-delete";
import { PlanNameCell } from "./components/plan-name-cell";
import { TargetProfileCount } from "./components/target-profiles";
import { useLoadedAgentsAndModels } from "./components/use-loaded-agents-and-models";
import { usePlanRowActions } from "./components/use-plan-row-actions";
import { PlanWizard } from "./plan-wizard/plan-wizard";

const MigrationPlansPage: React.FC = () => {
  const { t } = useTranslation();
  const canManagePlans = useHasSomeScopes(agenticWorkflowsWriteScopes);
  const runDialog = useRunMigrationPlanDialog();
  const canRunPlans = runDialog.open != null;
  const hasRowActions = canManagePlans || canRunPlans;

  const createButtonRef = React.useRef<HTMLButtonElement>(null);
  const { requestDelete, dialog: deleteDialog } = useDeletePlanDialog(
    undefined,
    createButtonRef
  );

  const [isWizardOpen, setIsWizardOpen] = React.useState(false);
  const [planToEdit, setPlanToEdit] = React.useState<MigrationPlan | null>(
    null
  );

  const { migrationPlans, isLoading, fetchError, refetch } =
    useFetchMigrationPlans({ withRunCounts: true });
  // The checks need both lists, so no plan is marked before they are read.
  const { agents, models } = useLoadedAgentsAndModels();
  const issuesOf = (plan: MigrationPlan) =>
    agents != null && models != null
      ? getPlanConfigurationChecks(plan, agents, models).filter(
          (check) => check.status === "issue"
        )
      : [];

  const filterCategories: FilterCategory<MigrationPlan, string>[] = [
    {
      categoryKey: "name",
      title: t("terms.name"),
      type: FilterType.search,
      placeholderText: t("agentic.plan.filterByName"),
      getItemValue: (item) => item.name,
    },
  ];

  const tableControls = useLocalTableControls({
    persistTo: "urlParams",
    persistenceKeyPrefix: TablePersistenceKeyPrefix.plans,
    tableName: "migration-plans-table",
    idProperty: "id",
    dataNameProperty: "name",
    items: migrationPlans,
    columnNames: {
      name: t("terms.name"),
      targetProfiles: t("terms.targetProfiles"),
    },
    // The Hub reports no target profiles without this capability, and the
    // column would say Unavailable in every row.
    forceNumRenderedColumns: capabilities.targetProfilePlans
      ? undefined
      : 1 + (hasRowActions ? 1 : 0),
    isFilterEnabled: true,
    isSortEnabled: true,
    isPaginationEnabled: true,
    hasActionsColumn: hasRowActions,
    filterCategories,
    initialItemsPerPage: 10,
    sortableColumns: ["name"],
    initialSort: { columnKey: "name", direction: "asc" },
    getSortValues: (item) => ({
      name: item.name,
    }),
    isLoading,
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

  const rowActions = usePlanRowActions({
    canManagePlans,
    openRun: runDialog.open,
    onEdit: (plan) => {
      setPlanToEdit(plan);
      setIsWizardOpen(true);
    },
    onDelete: requestDelete,
  });

  const closeWizard = () => {
    setIsWizardOpen(false);
    setPlanToEdit(null);
  };

  const isStale = fetchError != null && migrationPlans.length > 0;

  return (
    <>
      <PageSection hasBodyWrapper={false}>
        <PageHeader title={t("agentic.plan.plansTitle")} breadcrumbs={[]} />
      </PageSection>
      <PageSection hasBodyWrapper={false}>
        <div
          style={{
            backgroundColor:
              "var(--pf-t--global--background--color--primary--default)",
          }}
        >
          {isStale && (
            <AgenticFetchAlert
              className={spacing.mbMd}
              title={t("agentic.fetchError.staleTitle")}
              error={fetchError}
              onRetry={() => void refetch()}
            />
          )}
          <Toolbar
            {...toolbarProps}
            numberOfFiltersText={(count) =>
              t("agentic.common.filtersApplied", { count })
            }
          >
            <ToolbarContent>
              <FilterToolbar {...filterToolbarProps} breakpoint="lg" />
              <ToolbarGroup variant="action-group">
                {canManagePlans && (
                  <ToolbarItem>
                    <Button
                      ref={createButtonRef}
                      type="button"
                      id="create-migration-plan"
                      variant={ButtonVariant.primary}
                      onClick={() => setIsWizardOpen(true)}
                    >
                      {t("agentic.plan.createTitle")}
                    </Button>
                  </ToolbarItem>
                )}
              </ToolbarGroup>
              <ToolbarItem {...paginationToolbarItemProps}>
                <SimplePagination
                  idPrefix="migration-plans-table"
                  isTop
                  paginationProps={paginationProps}
                />
              </ToolbarItem>
            </ToolbarContent>
          </Toolbar>
          <Table {...tableProps} aria-label={t("agentic.plan.tableLabel")}>
            <Thead>
              <Tr>
                <TableHeaderContentWithControls {...tableControls}>
                  <Th {...getThProps({ columnKey: "name" })} />
                  {capabilities.targetProfilePlans && (
                    <Th {...getThProps({ columnKey: "targetProfiles" })} />
                  )}
                  {hasRowActions && (
                    <Th screenReaderText={t("actions.rowActions")} />
                  )}
                </TableHeaderContentWithControls>
              </Tr>
            </Thead>
            <ConditionalTableBody
              isLoading={isLoading}
              isError={fetchError != null && !isStale}
              errorEmptyState={
                <AgenticFetchError
                  error={fetchError}
                  onRetry={() => void refetch()}
                />
              }
              isNoData={currentPageItems.length === 0}
              noDataEmptyState={
                migrationPlans.length > 0 ? (
                  <NoDataEmptyState
                    title={t("message.noResultsFoundTitle")}
                    description={t("message.noResultsFoundBody")}
                  />
                ) : (
                  <NoDataEmptyState
                    title={t("agentic.plan.emptyTitle")}
                    actions={
                      canManagePlans ? (
                        <Button
                          variant={ButtonVariant.primary}
                          onClick={() => setIsWizardOpen(true)}
                        >
                          {t("agentic.plan.createTitle")}
                        </Button>
                      ) : undefined
                    }
                  />
                )
              }
              numRenderedColumns={numRenderedColumns}
            >
              <Tbody>
                {currentPageItems.map((plan, rowIndex) => (
                  <Tr key={plan.id} {...getTrProps({ item: plan })}>
                    <TableRowContentWithControls
                      {...tableControls}
                      item={plan}
                      rowIndex={rowIndex}
                    >
                      <Td {...getTdProps({ columnKey: "name" })}>
                        <PlanNameCell plan={plan} issues={issuesOf(plan)} />
                      </Td>
                      {capabilities.targetProfilePlans && (
                        <Td {...getTdProps({ columnKey: "targetProfiles" })}>
                          <TargetProfileCount
                            planId={plan.id}
                            migrationPaths={plan.migrationPaths}
                          />
                        </Td>
                      )}
                      {hasRowActions && (
                        <Td isActionCell>
                          <ActionsColumn
                            items={rowActions(plan)}
                            {...rowActionsFocusProps}
                            actionsToggle={rowActionsToggle(
                              t("actions.rowActionsFor", { name: plan.name })
                            )}
                          />
                        </Td>
                      )}
                    </TableRowContentWithControls>
                  </Tr>
                ))}
              </Tbody>
            </ConditionalTableBody>
          </Table>
          <SimplePagination
            idPrefix="migration-plans-table"
            isTop={false}
            paginationProps={paginationProps}
          />
        </div>
      </PageSection>

      <PlanWizard
        isOpen={isWizardOpen}
        plan={planToEdit}
        onClose={closeWizard}
      />

      {deleteDialog}
      {runDialog.modal}
    </>
  );
};

export default MigrationPlansPage;
