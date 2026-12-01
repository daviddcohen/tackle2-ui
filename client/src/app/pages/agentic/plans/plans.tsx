import * as React from "react";
import { useTranslation } from "react-i18next";
import {
  Button,
  ButtonVariant,
  Content,
  PageSection,
  Toolbar,
  ToolbarContent,
  ToolbarGroup,
  ToolbarItem,
} from "@patternfly/react-core";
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
import { AppPlaceholder } from "@app/components/AppPlaceholder";
import { ConditionalRender } from "@app/components/ConditionalRender";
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
import { AgenticFetchError } from "@app/components/agentic-fetch-error";
import { useLocalTableControls } from "@app/hooks/table-controls";
import { useBreadcrumbs } from "@app/hooks/useBreadcrumbs";
import { rowActionsFocusProps } from "@app/pages/agentic/components/menu-return-focus";
import { useFetchMigrationPlans } from "@app/queries/agentic";
import { agenticWorkflowsWriteScopes } from "@app/scopes";

import { useRunMigrationPlanLauncher } from "../components/run-migration-plan/run-migration-plan-launcher";

import { useDeletePlanDialog } from "./components/plan-delete";
import {
  archetypeFilterOptions,
  matchesArchetypeFilter,
  planNameValue,
} from "./components/plan-filters";
import { PlanNameCell } from "./components/plan-name-cell";
import { TargetProfilesCell } from "./components/target-profiles";
import { useLoadedAgentsAndModels } from "./components/use-loaded-agents-and-models";
import { usePlanRowActions } from "./components/use-plan-row-actions";
import { PlanWizard } from "./plan-wizard/plan-wizard";

const MigrationPlansPage: React.FC = () => {
  const { t } = useTranslation();
  const { to, linkCrumbs } = useBreadcrumbs(t("sidebar.plans"), []);
  const canManagePlans = useHasSomeScopes(agenticWorkflowsWriteScopes);
  const launcher = useRunMigrationPlanLauncher({ linkCrumbs });
  const canRunPlans = launcher.open != null;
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

  const { migrationPlans, isFetching, fetchError, refetch } =
    useFetchMigrationPlans({ withRunCounts: true });
  // The marker needs both secondary lists: no marker until they load, and
  // none if either fails.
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
      getItemValue: planNameValue,
    },
    // Without target profile plans no plan reports its archetypes.
    ...(capabilities.targetProfilePlans
      ? [
          {
            categoryKey: "archetype",
            title: t("terms.archetype"),
            type: FilterType.multiselect,
            placeholderText: t("agentic.plan.filterByArchetype"),
            selectOptions: archetypeFilterOptions(
              migrationPlans,
              t("agentic.execution.notAssigned")
            ),
            matcher: matchesArchetypeFilter,
          },
        ]
      : []),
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
    // Without target profile plans no plan reports them: rather than a
    // column that reads Unavailable in every row, the column is left out.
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
      name: planNameValue(item),
    }),
    isLoading: isFetching,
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
    expansionDerivedState: { isCellExpanded },
  } = tableControls;

  const rowActions = usePlanRowActions({
    canManagePlans,
    openRun: launcher.open,
    onEdit: (plan) => {
      setPlanToEdit(plan);
      setIsWizardOpen(true);
    },
    onDelete: requestDelete,
  });

  // The plan mutations invalidate the plans list: closing refetches nothing.
  const closeWizard = () => {
    setIsWizardOpen(false);
    setPlanToEdit(null);
  };

  return (
    <>
      <PageSection hasBodyWrapper={false}>
        <PageHeader
          title={t("agentic.plan.plansTitle")}
          description={
            <Content component="p">
              {/* Without target profile plans no target profile can use a
                  plan: a plan runs on applications chosen at launch. */}
              {capabilities.targetProfilePlans
                ? t("agentic.plan.plansDescription")
                : t("agentic.plan.plansDescriptionNoProfiles")}
            </Content>
          }
          breadcrumbs={[]}
        />
      </PageSection>
      <PageSection hasBodyWrapper={false}>
        <ConditionalRender
          when={isFetching && !(migrationPlans || fetchError)}
          then={<AppPlaceholder />}
        >
          <div
            style={{
              backgroundColor:
                "var(--pf-t--global--background--color--primary--default)",
            }}
          >
            <Toolbar {...toolbarProps}>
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
                        onClick={() => {
                          setPlanToEdit(null);
                          setIsWizardOpen(true);
                        }}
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
                      <Th
                        {...getThProps({ columnKey: "targetProfiles" })}
                        info={{
                          popover: t("agentic.plan.targetProfilesHelp"),
                          ariaLabel: t("agentic.plan.targetProfilesHelpLabel"),
                          popoverProps: {
                            closeBtnAriaLabel: t("actions.close"),
                            "aria-label": t(
                              "agentic.plan.targetProfilesHelpLabel"
                            ),
                          },
                        }}
                      />
                    )}
                    {hasRowActions && (
                      <Th screenReaderText={t("actions.rowActions")} />
                    )}
                  </TableHeaderContentWithControls>
                </Tr>
              </Thead>
              <ConditionalTableBody
                isLoading={isFetching}
                isError={!!fetchError}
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
                      description={
                        canManagePlans
                          ? t("agentic.plan.emptyDescription")
                          : t("agentic.plan.emptyDescriptionReadOnly")
                      }
                      actions={
                        canManagePlans ? (
                          <Button
                            variant={ButtonVariant.primary}
                            onClick={() => {
                              setPlanToEdit(null);
                              setIsWizardOpen(true);
                            }}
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
                {currentPageItems?.map((plan, rowIndex) => (
                  <Tbody key={plan.id} isExpanded={isCellExpanded(plan)}>
                    <Tr {...getTrProps({ item: plan })}>
                      <TableRowContentWithControls
                        {...tableControls}
                        item={plan}
                        rowIndex={rowIndex}
                      >
                        <Td {...getTdProps({ columnKey: "name" })}>
                          <PlanNameCell
                            plan={plan}
                            issues={issuesOf(plan)}
                            linkTo={to}
                          />
                        </Td>
                        {/* The width sits on the cell: on a Th with info, PF
                            also applies it to the header text, which truncates. */}
                        {capabilities.targetProfilePlans && (
                          <Td
                            {...getTdProps({ columnKey: "targetProfiles" })}
                            width={50}
                          >
                            <TargetProfilesCell
                              planName={plan.name}
                              migrationPaths={plan.migrationPaths}
                              linkTo={to}
                            />
                          </Td>
                        )}
                        {hasRowActions && (
                          <Td isActionCell>
                            <ActionsColumn
                              items={rowActions(plan)}
                              {...rowActionsFocusProps}
                            />
                          </Td>
                        )}
                      </TableRowContentWithControls>
                    </Tr>
                  </Tbody>
                ))}
              </ConditionalTableBody>
            </Table>
            <SimplePagination
              idPrefix="migration-plans-table"
              isTop={false}
              paginationProps={paginationProps}
            />
          </div>
        </ConditionalRender>
      </PageSection>

      <PlanWizard
        isOpen={isWizardOpen}
        plan={planToEdit}
        onClose={closeWizard}
      />

      {deleteDialog}
      {launcher.modal}
    </>
  );
};

export default MigrationPlansPage;
