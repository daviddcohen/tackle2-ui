import * as React from "react";
import { useTranslation } from "react-i18next";
import { Alert, AlertActionLink, DropdownItem } from "@patternfly/react-core";
import spacing from "@patternfly/react-styles/css/utilities/Spacing/spacing";

import { isAgenticEnabled } from "@app/Constants";
import {
  ApplicationMigrationDisplayStatus,
  getMigrationDisplayStatus,
  unlistedMigration,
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
import { statusPresentation } from "@app/pages/agentic/components/agentic-status";
import { useRunMigrationPlanDialog } from "@app/pages/agentic/components/run-migration-plan/run-migration-plan-dialog";
import { useFetchApplicationMigrations } from "@app/queries/agentic";
import {
  agenticWorkflowRunsCreateScopes,
  agenticWorkflowRunsReadScopes,
} from "@app/scopes";

import { ApplicationActionSlots } from "../application-actions/use-application-actions";
import { useRunOfferBlockedReason } from "../application-detail/components/run-offer";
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
  "notConfigured",
  "preflightBlocked",
  "reviewRequired",
  "preflightReady",
  "succeeded",
  "canceled",
];

/** Leaves the statuses that this Hub never reports out of the filter. */
const canReportStatus = (status: ApplicationMigrationDisplayStatus) => {
  switch (status) {
    case "actionRequired":
      return capabilities.stageApproval;
    case "canceled":
      return capabilities.runCancel;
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
  onStarted: () => void;
}

/**
 * What the agentic API adds to the application inventory. It adds nothing
 * when the agentic API is off.
 */
export const useAgenticInventory = ({
  applications,
  onStarted,
}: AgenticInventoryOptions) => {
  const { t } = useTranslation();
  // The Hub answers 403 to a user who cannot read plan runs.
  const canReadRuns = useHasSomeScopes(agenticWorkflowRunsReadScopes);
  const isMigrationShown = isAgenticEnabled && canReadRuns;
  const canRunWorkflows = useHasSomeScopes(agenticWorkflowRunsCreateScopes);
  const canStartMigrations = isMigrationShown && canRunWorkflows;
  const skills = useManageApplicationSkills();

  const applicationIds = applications
    .map((application) => application.id)
    .filter((id): id is number => id != null);
  // An empty list of ids disables the query.
  const {
    migrations,
    isLoading: isLoadingMigrations,
    fetchError: migrationsFetchError,
    refetch: refetchMigrations,
    hasMigrations,
  } = useFetchApplicationMigrations(isMigrationShown ? applicationIds : [], {
    all: true,
  });
  const getMigration = (application: DecoratedApplication) =>
    application.id != null
      ? (migrations[application.id] ?? unlistedMigration())
      : unlistedMigration();
  const getStatus = (application: DecoratedApplication) =>
    getMigrationDisplayStatus(getMigration(application));

  const runDialog = useRunMigrationPlanDialog({ onStarted });
  const startMigrationsFor = (rows: DecoratedApplication[]) =>
    runDialog.open?.(
      rows.flatMap((application) =>
        application.id != null
          ? [{ id: application.id, name: application.name }]
          : []
      )
    );
  const runOfferBlockedReason = useRunOfferBlockedReason();
  const startRowProps = (application: DecoratedApplication) => {
    const blockedReason = runOfferBlockedReason(
      application,
      hasMigrations ? getMigration(application) : undefined
    );
    return blockedReason != null
      ? disabledActionProps(blockedReason, "left")
      : {};
  };

  const statusFilter: FilterCategory<DecoratedApplication, string> = {
    categoryKey: MIGRATION_COLUMN,
    title: t("agentic.execution.statusFilter"),
    type: FilterType.multiselect,
    placeholderText:
      t("actions.filterBy", { what: t("terms.status").toLowerCase() }) + "...",
    // A filter without options is disabled.
    selectOptions:
      migrationsFetchError != null && !hasMigrations
        ? []
        : agenticMigrationStatuses.filter(canReportStatus).map((status) => ({
            value: status,
            label: t(statusPresentation.migration[status].labelKey),
          })),
    maxMenuHeight: "24rem",
    getItemValue: getStatus,
  };
  const filterCategories = isMigrationShown ? [statusFilter] : [];

  // This counts every application, not only those on the page.
  const actionRequiredCount =
    isMigrationShown && capabilities.stageApproval && hasMigrations
      ? applications.filter(
          (application) => getStatus(application) === "actionRequired"
        ).length
      : 0;

  return {
    isEnabled: isMigrationShown,
    columnTitle: t("agentic.execution.columnTitle"),
    /** Sorts by urgency. A status that the UI does not know comes last. */
    sortValue: (application: DecoratedApplication) => {
      const rank = agenticMigrationStatuses.indexOf(getStatus(application));
      return rank >= 0 ? rank : agenticMigrationStatuses.length;
    },
    filterCategories,

    alerts: (filters: {
      filterValues: IFilterValues<string>;
      setFilterValues: (values: IFilterValues<string>) => void;
    }) => (
      <>
        {isMigrationShown && migrationsFetchError != null && (
          <AgenticFetchAlert
            className={spacing.mbMd}
            title={
              hasMigrations
                ? t("agentic.fetchError.staleTitle")
                : t("agentic.execution.statusUnavailable")
            }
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
          migration={hasMigrations ? getMigration(application) : undefined}
          isLoading={isLoadingMigrations}
          applicationId={application.id}
        />
      ),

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
        {canStartMigrations && runDialog.modal}
        {skills.modal}
      </>
    ),
  };
};
