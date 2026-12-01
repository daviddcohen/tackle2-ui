import * as React from "react";
import { useTranslation } from "react-i18next";
import { Alert, AlertActionLink, DropdownItem } from "@patternfly/react-core";
import spacing from "@patternfly/react-styles/css/utilities/Spacing/spacing";

import { isAgenticEnabled } from "@app/Constants";
import {
  ApplicationMigrationDisplayStatus,
  UNCONFIGURED_MIGRATION,
  getApplicationPlans,
  getMigrationDisplayStatus,
  isPreflightReady,
} from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { useHasSomeScopes } from "@app/auth";
import {
  FilterCategory,
  FilterType,
  IFilterValues,
} from "@app/components/FilterToolbar/FilterToolbar";
import { disabledActionProps } from "@app/components/action-props";
import { AgenticFetchAlert } from "@app/components/agentic-fetch-error";
import { BreadcrumbEntry, LinkTarget } from "@app/hooks/useBreadcrumbs";
import { statusPresentation } from "@app/pages/agentic/components/agentic-status";
import { useRunMigrationPlanLauncher } from "@app/pages/agentic/components/run-migration-plan/run-migration-plan-launcher";
import { useFetchApplicationMigrations } from "@app/queries/agentic";
import {
  agenticWorkflowRunsCreateScopes,
  agenticWorkflowRunsReadScopes,
} from "@app/scopes";
import { universalComparator } from "@app/utils/utils";

import { ApplicationActionSlots } from "../application-actions/use-application-actions";
import { useManageApplicationSkills } from "../components/agentic-migration/use-manage-application-skills";
import { DecoratedApplication } from "../useDecoratedApplications";

import { ColumnAgenticMigration } from "./components/column-agentic-migration";

/** The inventory's column and filter key for the migration status. */
export const MIGRATION_COLUMN = "agenticMigration";

/** Migration status filter options, most urgent first. */
const agenticMigrationStatuses: ApplicationMigrationDisplayStatus[] = [
  "actionRequired",
  "failed",
  "running",
  "pending",
  "preflightBlocked",
  "reviewRequired",
  "preflightReady",
  "notConfigured",
  "succeeded",
];

/**
 * Whether the migration views can report `status`. Without the server's
 * aggregate (`applicationMigrations`) the views are composed from the runs:
 * no review before a start, and "not configured" only while target profiles
 * name plans. A decision exists only with stage approvals.
 */
const canReportStatus = (status: ApplicationMigrationDisplayStatus) => {
  switch (status) {
    case "actionRequired":
      return capabilities.stageApproval;
    case "reviewRequired":
      return capabilities.applicationMigrations;
    case "notConfigured":
      return (
        capabilities.applicationMigrations || capabilities.targetProfilePlans
      );
    default:
      return true;
  }
};

interface AgenticInventoryOptions {
  applications: DecoratedApplication[];
  /** The inventory's breadcrumb link builder and trail, carried to the pages its links and runs open. */
  linkTo: (pathname: string, search?: string) => LinkTarget;
  linkCrumbs: BreadcrumbEntry[];
  /** Called once a migration started (the inventory clears its selection). */
  onStarted: () => void;
}

/**
 * Everything the agentic API adds to the application inventory: the
 * Migration column, its two filters, the alerts above the toolbar, Run
 * migration plan (toolbar kebab and row) and Manage skills (row), with their
 * modals. Without the agentic API, or for a user who cannot read plan runs,
 * it adds no migration status or Run migration plan, and the migrations
 * query stays disabled.
 */
export const useAgenticInventory = ({
  applications,
  linkTo,
  linkCrumbs,
  onStarted,
}: AgenticInventoryOptions) => {
  const { t } = useTranslation();
  // The status is composed from the plan runs: without reading them the
  // Hub answers 403, so the column, filters and alerts are left out.
  const canReadRuns = useHasSomeScopes(agenticWorkflowRunsReadScopes);
  const isMigrationShown = isAgenticEnabled && canReadRuns;
  const canRunWorkflows = useHasSomeScopes(agenticWorkflowRunsCreateScopes);
  // The run dialog reads the statuses too.
  const canStartMigrations = isMigrationShown && canRunWorkflows;
  const skills = useManageApplicationSkills();

  const applicationIds = applications
    .map((application) => application.id)
    .filter((id): id is number => id != null);
  // Without the agentic API or the read scope the query is disabled (no
  // application ids). It never blocks the inventory: while it loads or if
  // it fails, the rows render and only the Migration column degrades.
  const {
    migrations,
    isLoading: isLoadingMigrations,
    fetchError: migrationsFetchError,
    refetch: refetchMigrations,
  } = useFetchApplicationMigrations(isMigrationShown ? applicationIds : []);
  const areMigrationsAvailable =
    !isLoadingMigrations && migrationsFetchError == null;
  const getMigration = (application: DecoratedApplication) =>
    application.id != null
      ? (migrations[application.id] ?? UNCONFIGURED_MIGRATION)
      : UNCONFIGURED_MIGRATION;
  const getStatus = (application: DecoratedApplication) =>
    getMigrationDisplayStatus(getMigration(application));

  const launcher = useRunMigrationPlanLauncher({
    // While the inventory's query is loading or failed, the dialog fetches
    // (and reports errors) itself.
    migrations: areMigrationsAvailable ? migrations : undefined,
    linkCrumbs,
    onStarted,
  });
  const startMigrationsFor = (rows: DecoratedApplication[]) =>
    launcher.open?.(
      rows.flatMap((application) =>
        application.id != null
          ? [{ id: application.id, name: application.name }]
          : []
      )
    );
  // A row that cannot start says why: the server's reason, or that only
  // ready applications start, never a bare status word. While the statuses
  // load or after they failed, the dialog reads them and reports that itself.
  const startRowProps = (application: DecoratedApplication) => {
    const migration = getMigration(application);
    if (!areMigrationsAvailable || isPreflightReady(migration)) return {};
    return disabledActionProps(
      migration.preflightReason || t("agentic.execution.readyOnly"),
      "left"
    );
  };

  const statusFilter: FilterCategory<DecoratedApplication, string> = {
    categoryKey: MIGRATION_COLUMN,
    title: t("agentic.execution.statusFilter"),
    type: FilterType.multiselect,
    placeholderText:
      t("actions.filterBy", {
        what: t("agentic.execution.statusFilter").toLowerCase(),
      }) + "...",
    // Without the statuses there is nothing to filter: no options
    // disables the control.
    selectOptions:
      migrationsFetchError != null
        ? []
        : agenticMigrationStatuses.filter(canReportStatus).map((status) => ({
            value: status,
            label: t(statusPresentation.migration[status].labelKey),
          })),
    maxMenuHeight: "24rem",
    getItemValue: getStatus,
  };
  const planFilter: FilterCategory<DecoratedApplication, string> = {
    categoryKey: "migrationPlan",
    title: t("agentic.execution.planFilter"),
    type: FilterType.multiselect,
    placeholderText:
      t("actions.filterBy", {
        what: t("agentic.execution.planFilter").toLowerCase(),
      }) + "...",
    // Every plan an application can run, and an application
    // matches each of them, like the plan's application count.
    selectOptions: Object.values(migrations)
      .flatMap(getApplicationPlans)
      .filter(
        (plan, index, plans) =>
          plans.findIndex(({ id }) => id === plan.id) === index
      )
      .map((plan) => ({ value: plan.id, label: plan.name }))
      .sort((a, b) => universalComparator(a.label, b.label)),
    matcher: (filter: string, item: DecoratedApplication) =>
      getApplicationPlans(getMigration(item)).some(
        (plan) => String(plan.id) === filter
      ),
  };
  // Plans come from target profiles: without them no application names
  // one, so there is no plan filter.
  const filterCategories = !isMigrationShown
    ? []
    : capabilities.targetProfilePlans
      ? [statusFilter, planFilter]
      : [statusFilter];

  // Every application, not only the current page or filter. A decision
  // exists only with stage approvals.
  const actionRequiredCount =
    isMigrationShown && capabilities.stageApproval && areMigrationsAvailable
      ? applications.filter(
          (application) => getStatus(application) === "actionRequired"
        ).length
      : 0;

  return {
    isEnabled: isMigrationShown,
    columnTitle: t("agentic.execution.columnTitle"),
    sortValue: getStatus,
    filterCategories,

    /**
     * The alerts above the toolbar; "Show applications" filters on the
     * status. Their titles are h2, right under the page's h1.
     */
    alerts: (filters: {
      filterValues: IFilterValues<string>;
      setFilterValues: (values: IFilterValues<string>) => void;
    }) => (
      <>
        {isMigrationShown && migrationsFetchError != null && (
          <AgenticFetchAlert
            className={spacing.mbMd}
            title={t("agentic.execution.statusUnavailable")}
            error={migrationsFetchError}
            onRetry={() => void refetchMigrations()}
          />
        )}
        {actionRequiredCount > 0 && (
          <Alert
            isInline
            variant="warning"
            className={spacing.mbMd}
            component="h2"
            title={t("agentic.execution.needAction", {
              count: actionRequiredCount,
            })}
            actionLinks={
              <AlertActionLink
                onClick={() =>
                  filters.setFilterValues({
                    ...filters.filterValues,
                    [MIGRATION_COLUMN]: ["actionRequired"],
                  })
                }
              >
                {t("agentic.execution.showApplications")}
              </AlertActionLink>
            }
          />
        )}
      </>
    ),

    cell: (application: DecoratedApplication) =>
      application.id != null && (
        <ColumnAgenticMigration
          migration={
            areMigrationsAvailable ? getMigration(application) : undefined
          }
          isLoading={isLoadingMigrations}
          applicationId={application.id}
          linkTo={linkTo}
        />
      ),

    /** The toolbar kebab's Run migration plan, first in the group that acts on the selection. */
    toolbarItems: (selectedRows: DecoratedApplication[]) =>
      canStartMigrations
        ? [
            <DropdownItem
              key="run-migration-plan"
              isDisabled={selectedRows.length < 1}
              onClick={() => startMigrationsFor(selectedRows)}
            >
              {t("agentic.execution.startMigration")}
            </DropdownItem>,
          ]
        : [],

    rowActions: (
      application: DecoratedApplication
    ): ApplicationActionSlots => ({
      afterEdit: [
        canStartMigrations && {
          title: t("agentic.execution.startMigration"),
          itemKey: "startAgenticMigration",
          onClick: () => startMigrationsFor([application]),
          ...startRowProps(application),
        },
      ],
      manage: [skills.action(application)],
    }),

    modals: (
      <>
        {canStartMigrations && launcher.modal}
        {skills.modal}
      </>
    ),
  };
};
