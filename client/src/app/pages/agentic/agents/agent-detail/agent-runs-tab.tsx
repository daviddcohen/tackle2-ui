import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, generatePath } from "react-router";
import {
  Button,
  Label,
  LabelGroup,
  Toolbar,
  ToolbarContent,
  ToolbarItem,
} from "@patternfly/react-core";
import { Table, Tbody, Td, Th, Thead, Tr } from "@patternfly/react-table";

import { DevPaths } from "@app/Paths";
import {
  AgentTestRun,
  EntityId,
  PlanRun,
  RUN_STATUS_ATTENTION_ORDER,
  StageRun,
  getCurrentStage,
  isTerminalRunPhase,
  runStatusAttentionRank,
  stageRunDurationSeconds,
  startedSortValue,
} from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { failureReasonText } from "@app/agentic/run-outcome";
import { EmptyTextMessage } from "@app/components/EmptyTextMessage";
import { FilterToolbar, FilterType } from "@app/components/FilterToolbar";
import { NoDataEmptyState } from "@app/components/NoDataEmptyState";
import { SimplePagination } from "@app/components/SimplePagination";
import {
  ConditionalTableBody,
  TableHeaderContentWithControls,
  TableRowContentWithControls,
} from "@app/components/TableControls";
import { AgenticFetchError } from "@app/components/agentic-fetch-error";
import {
  useLocalTableControlDerivedState,
  useLocalTableControls,
  useTableControlProps,
  useTableControlState,
} from "@app/hooks/table-controls";
import {
  RunStatus,
  statusPresentation,
} from "@app/pages/agentic/components/agentic-status";
import { planRunPath, stageRunPath } from "@app/pages/agentic/paths";
import { NoPlanRunsEmptyState } from "@app/pages/applications/application-detail/components/run-offer";
import { useFetchAgentTestRuns, useFetchPlanRuns } from "@app/queries/agentic";
import { formatTableDate } from "@app/utils/utils";

import {
  DetailSection,
  DetailSections,
  SectionEmpty,
} from "../../components/detail-section";
import { DurationValue } from "../../components/duration-value";
import {
  durationSortValue,
  runFilterCategories,
} from "../../components/plan-run-rows";
import { hasAgentRun } from "../../components/plan-run-stages-table";
import {
  PlanRunName,
  planRunFailureReason,
} from "../../components/plan-runs-table";

interface AgentStageRow {
  id: string;
  run: PlanRun;
  stageRun: StageRun;
}

type AgentStageSortColumn =
  "run" | "application" | "plan" | "status" | "started" | "duration";

const PAGE_SIZE = 10;

const useEmptyValues = () => {
  const { t } = useTranslation();
  return {
    notStarted: <EmptyTextMessage message={t("terms.notStarted")} />,
    none: <EmptyTextMessage message={t("terms.none")} />,
    unavailable: <EmptyTextMessage message={t("agentic.common.unavailable")} />,
  };
};

/** One row for each plan run stage that this agent ran or runs. */
const StageRunsSection: React.FC<{
  agentId: EntityId;
  planRuns: PlanRun[];
  isLoading: boolean;
  fetchError: unknown;
  onRetry: () => void;
}> = ({ agentId, planRuns, isLoading, fetchError, onRetry }) => {
  const { t } = useTranslation();
  const { notStarted, none, unavailable } = useEmptyValues();
  const rows = React.useMemo<AgentStageRow[]>(
    () =>
      planRuns.flatMap((run) =>
        run.stageRuns
          .filter(
            (stageRun) => stageRun.agent.id === agentId && hasAgentRun(stageRun)
          )
          .map((stageRun) => ({
            id: `${run.name}-${stageRun.stageId}`,
            run,
            stageRun,
          }))
      ),
    [planRuns, agentId]
  );
  // The stages of a workflow run have no times until the controller reports the
  // proposed `startTime` and `completionTime`. Until then both columns are hidden.
  const hasTimes = rows.some(({ stageRun }) => stageRun.startedAt != null);

  const columnNames = {
    run: t("terms.name"),
    application: t("terms.application"),
    plan: t("agentic.entity.migrationPlan"),
    stage: t("terms.stage"),
    status: t("terms.status"),
    started: t("terms.started"),
    duration: t("terms.duration"),
  };
  const runFilters = runFilterCategories(t, rows);
  // Composed by hand, not with useLocalTableControls: the Duration sort needs
  // the direction, since stages without a duration sort last both ways.
  const controlArgs = {
    persistTo: "urlParams" as const,
    persistenceKeyPrefix: "agentRuns",
    tableName: "agent-stage-runs-table",
    idProperty: "id" as const,
    items: rows,
    columnNames,
    isFilterEnabled: true as const,
    filterCategories: [
      runFilters.name,
      runFilters.plan,
      {
        categoryKey: "status",
        title: t("terms.status"),
        type: FilterType.multiselect,
        placeholderText: t("agentic.planRunsTable.filterByStatus"),
        selectOptions: RUN_STATUS_ATTENTION_ORDER.filter((status) =>
          rows.some(({ stageRun }) => stageRun.status === status)
        ).map((status) => ({
          value: status,
          label: t(statusPresentation.run[status].labelKey),
        })),
        matcher: (filter: string, row: AgentStageRow) =>
          row.stageRun.status === filter,
      },
      runFilters.application,
    ],
    isSortEnabled: true as const,
    // Stage does not sort: there is no room for its button at 1280 px.
    sortableColumns: [
      "run",
      "application",
      "plan",
      "status",
      "started",
      "duration",
    ] as AgentStageSortColumn[],
    initialSort: { columnKey: "started" as const, direction: "desc" as const },
    isPaginationEnabled: true as const,
    initialItemsPerPage: PAGE_SIZE,
    forceNumRenderedColumns: hasTimes
      ? undefined
      : Object.keys(columnNames).length - 2,
    isLoading,
  };
  const controlState = useTableControlState(controlArgs);
  const direction = controlState.sortState.activeSort?.direction ?? "desc";
  const derivedState = useLocalTableControlDerivedState({
    ...controlArgs,
    ...controlState,
    getSortValues: ({ run, stageRun }: AgentStageRow) => ({
      run: run.name,
      application: run.application?.name ?? "",
      plan: run.plan.name,
      status: `${runStatusAttentionRank(stageRun.status)} ${run.application?.name ?? ""} ${run.name}`,
      // Without stage times the list is newest run first, each run's stages
      // in order.
      started: !hasTimes
        ? Date.parse(run.startedAt ?? run.createdAt) || 0
        : startedSortValue(stageRun.status, stageRun.startedAt),
      duration: durationSortValue(stageRunDurationSeconds(stageRun), direction),
    }),
  });
  const tableControls = useTableControlProps({
    ...controlArgs,
    ...controlState,
    ...derivedState,
    ...controlState.columnState,
  });
  const {
    currentPageItems,
    numRenderedColumns,
    propHelpers: {
      toolbarProps,
      filterToolbarProps,
      paginationProps,
      paginationToolbarItemProps,
      tableProps,
      getThProps,
      getTrProps,
      getTdProps,
    },
  } = tableControls;

  const isKnown = !isLoading && fetchError == null;
  return isKnown && rows.length === 0 ? (
    <NoPlanRunsEmptyState headingLevel="h2" />
  ) : (
    <>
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
              idPrefix="agent-stage-runs-table"
              isTop
              paginationProps={paginationProps}
            />
          </ToolbarItem>
        </ToolbarContent>
      </Toolbar>
      <Table
        {...tableProps}
        aria-label={t("agentic.agentDetail.planStagesTitle")}
      >
        <Thead>
          <Tr>
            <TableHeaderContentWithControls {...tableControls}>
              {/* The width keeps the run's name on one line at 1440 px. */}
              <Th
                {...getThProps({ columnKey: "run" })}
                modifier="wrap"
                width={25}
              />
              <Th
                {...getThProps({ columnKey: "application" })}
                modifier="wrap"
              />
              <Th {...getThProps({ columnKey: "plan" })} modifier="wrap" />
              <Th {...getThProps({ columnKey: "stage" })} modifier="wrap" />
              <Th
                {...getThProps({ columnKey: "status" })}
                modifier="fitContent"
              />
              {hasTimes && (
                <>
                  <Th
                    {...getThProps({ columnKey: "started" })}
                    modifier="fitContent"
                  />
                  <Th
                    {...getThProps({ columnKey: "duration" })}
                    modifier="fitContent"
                  />
                </>
              )}
            </TableHeaderContentWithControls>
          </Tr>
        </Thead>
        <ConditionalTableBody
          isLoading={isLoading}
          isError={fetchError != null}
          errorEmptyState={
            <AgenticFetchError error={fetchError} onRetry={onRetry} />
          }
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
            {currentPageItems.map((row, rowIndex) => {
              const { run, stageRun } = row;
              return (
                <Tr key={row.id} {...getTrProps({ item: row })}>
                  <TableRowContentWithControls
                    {...tableControls}
                    item={row}
                    rowIndex={rowIndex}
                  >
                    <Td {...getTdProps({ columnKey: "run" })}>
                      <Link to={planRunPath(run.name)}>
                        <PlanRunName name={run.name} />
                      </Link>
                    </Td>
                    <Td {...getTdProps({ columnKey: "application" })}>
                      {run.application != null ? (
                        <Link
                          to={generatePath(DevPaths.applicationDetails, {
                            applicationId: String(run.application.id),
                          })}
                        >
                          {run.application.name}
                        </Link>
                      ) : (
                        none
                      )}
                    </Td>
                    <Td {...getTdProps({ columnKey: "plan" })}>
                      <Link
                        to={generatePath(DevPaths.migrationPlanDetails, {
                          planId: run.plan.id,
                        })}
                      >
                        {run.plan.name}
                      </Link>
                    </Td>
                    <Td {...getTdProps({ columnKey: "stage" })}>
                      <Link to={stageRunPath(run.name, stageRun.stageId)}>
                        {stageRun.name}
                      </Link>
                    </Td>
                    <Td
                      modifier="nowrap"
                      {...getTdProps({ columnKey: "status" })}
                    >
                      <RunStatus
                        status={stageRun.status}
                        runEnded={isTerminalRunPhase(run.status)}
                        reason={
                          stageRun.status === "Failed"
                            ? planRunFailureReason(t, run, getCurrentStage(run))
                            : undefined
                        }
                      />
                    </Td>
                    {hasTimes && (
                      <>
                        <Td
                          modifier="nowrap"
                          {...getTdProps({ columnKey: "started" })}
                        >
                          {stageRun.status === "Pending"
                            ? notStarted
                            : stageRun.startedAt
                              ? formatTableDate(new Date(stageRun.startedAt))
                              : unavailable}
                        </Td>
                        <Td
                          modifier="nowrap"
                          {...getTdProps({ columnKey: "duration" })}
                        >
                          <DurationValue
                            seconds={stageRunDurationSeconds(stageRun)}
                            phase={stageRun.status}
                          />
                        </Td>
                      </>
                    )}
                  </TableRowContentWithControls>
                </Tr>
              );
            })}
          </Tbody>
        </ConditionalTableBody>
      </Table>
      <SimplePagination
        idPrefix="agent-stage-runs-table"
        isTop={false}
        paginationProps={paginationProps}
      />
    </>
  );
};

const AddedSkillsCell: React.FC<{
  run: AgentTestRun;
}> = ({ run }) => {
  const { t } = useTranslation();
  const addedSkills = run.addedSkills ?? [];
  if (addedSkills.length === 0) {
    return <EmptyTextMessage message={t("terms.none")} />;
  }
  return (
    <LabelGroup
      isCompact
      numLabels={2}
      aria-label={t("agentic.agentDetail.addedSkillsOfRun", {
        application: run.application?.name ?? t("agentic.common.unavailable"),
        started:
          run.startedAt != null
            ? formatTableDate(new Date(run.startedAt))
            : t("terms.notStarted"),
      })}
      collapsedText={t("agentic.agentDetail.moreAddedSkills", {
        count: addedSkills.length - 2,
      })}
      expandedText={t("terms.showLess")}
    >
      {addedSkills.map((skill) => (
        <Label
          key={skill.id}
          variant="outline"
          isCompact
          textMaxWidth="18ch"
          render={({ className, content, componentRef }) => (
            <Link
              to={generatePath(DevPaths.skillDetails, { skillId: skill.id })}
              className={className}
              ref={componentRef}
            >
              {content}
            </Link>
          )}
        >
          {skill.name}
        </Label>
      ))}
    </LabelGroup>
  );
};

const TestRunsSection: React.FC<{
  testRuns: AgentTestRun[];
  isLoading: boolean;
  fetchError: unknown;
  onRetry: () => void;
  canTestAgent: boolean;
  onStartTest: () => void;
}> = ({
  testRuns,
  isLoading,
  fetchError,
  onRetry,
  canTestAgent,
  onStartTest,
}) => {
  const { t } = useTranslation();
  const { notStarted, unavailable } = useEmptyValues();
  const hasAddedSkills = capabilities.agentTestRunAddedSkills;

  const tableControls = useLocalTableControls({
    tableName: "agent-test-runs-table",
    idProperty: "id",
    items: testRuns,
    columnNames: {
      run: t("agentic.agentDetail.testRun"),
      application: t("terms.application"),
      task: t("terms.task"),
      addedSkills: t("agentic.agentDetail.addedSkills"),
      status: t("terms.status"),
      started: t("terms.started"),
    },
    isSortEnabled: true,
    sortableColumns: ["started"],
    initialSort: { columnKey: "started", direction: "desc" },
    getSortValues: (run) => ({
      // A run that never started sorts by when it was created.
      started: startedSortValue(run.phase, run.startedAt ?? run.createdAt),
    }),
    isPaginationEnabled: true,
    initialItemsPerPage: PAGE_SIZE,
    isLoading,
  });
  const {
    currentPageItems,
    numRenderedColumns,
    propHelpers: {
      paginationProps,
      tableProps,
      getThProps,
      getTrProps,
      getTdProps,
    },
  } = tableControls;

  const isKnown = !isLoading && fetchError == null;
  return (
    <DetailSection title={t("agentic.agentDetail.testRunsTitle")}>
      {isKnown && testRuns.length === 0 ? (
        <SectionEmpty
          action={
            canTestAgent ? (
              <Button variant="link" isInline onClick={onStartTest}>
                {t("agentic.agent.startTest")}
              </Button>
            ) : undefined
          }
        >
          {t("agentic.agentDetail.testRunsEmpty")}
        </SectionEmpty>
      ) : (
        <>
          <Table
            {...tableProps}
            aria-label={t("agentic.agentDetail.testRunsTitle")}
          >
            <Thead>
              <Tr>
                <TableHeaderContentWithControls {...tableControls}>
                  <Th
                    {...getThProps({ columnKey: "run" })}
                    modifier="fitContent"
                  />
                  <Th
                    {...getThProps({ columnKey: "application" })}
                    width={20}
                  />
                  <Th {...getThProps({ columnKey: "task" })} />
                  {hasAddedSkills && (
                    <Th
                      {...getThProps({ columnKey: "addedSkills" })}
                      width={25}
                    />
                  )}
                  <Th
                    {...getThProps({ columnKey: "status" })}
                    modifier="fitContent"
                  />
                  <Th
                    {...getThProps({ columnKey: "started" })}
                    modifier="fitContent"
                  />
                </TableHeaderContentWithControls>
              </Tr>
            </Thead>
            <ConditionalTableBody
              isLoading={isLoading}
              isError={fetchError != null}
              errorEmptyState={
                <AgenticFetchError error={fetchError} onRetry={onRetry} />
              }
              numRenderedColumns={
                hasAddedSkills ? numRenderedColumns : numRenderedColumns - 1
              }
            >
              <Tbody>
                {currentPageItems.map((run, rowIndex) => (
                  <Tr key={run.id} {...getTrProps({ item: run })}>
                    <TableRowContentWithControls
                      {...tableControls}
                      item={run}
                      rowIndex={rowIndex}
                    >
                      <Td
                        modifier="nowrap"
                        {...getTdProps({ columnKey: "run" })}
                      >
                        <Link
                          to={generatePath(DevPaths.agentTestRunDetails, {
                            agentId: run.agent.id,
                            runId: run.id,
                          })}
                        >
                          {run.id}
                        </Link>
                      </Td>
                      <Td {...getTdProps({ columnKey: "application" })}>
                        {run.application != null ? (
                          <Link
                            to={generatePath(DevPaths.applicationDetails, {
                              applicationId: String(run.application.id),
                            })}
                          >
                            {run.application.name}
                          </Link>
                        ) : (
                          unavailable
                        )}
                      </Td>
                      <Td
                        modifier="truncate"
                        tooltip={run.task}
                        {...getTdProps({ columnKey: "task" })}
                      >
                        {run.task}
                      </Td>
                      {hasAddedSkills && (
                        <Td {...getTdProps({ columnKey: "addedSkills" })}>
                          <AddedSkillsCell run={run} />
                        </Td>
                      )}
                      <Td
                        modifier={run.waitingReason == null ? "nowrap" : "wrap"}
                        {...getTdProps({ columnKey: "status" })}
                      >
                        <RunStatus
                          status={run.phase}
                          supportingText={run.waitingReason}
                          reason={
                            run.phase === "Failed" && run.failureReason != null
                              ? failureReasonText(
                                  run.failureReason,
                                  t("agentic.common.turnCancelled")
                                )
                              : undefined
                          }
                        />
                      </Td>
                      <Td
                        modifier="nowrap"
                        {...getTdProps({ columnKey: "started" })}
                      >
                        {/* A run that failed before its pod never started. */}
                        {run.startedAt != null && run.phase !== "Pending"
                          ? formatTableDate(new Date(run.startedAt))
                          : notStarted}
                      </Td>
                    </TableRowContentWithControls>
                  </Tr>
                ))}
              </Tbody>
            </ConditionalTableBody>
          </Table>
          <SimplePagination
            idPrefix="agent-test-runs-table"
            isTop={false}
            paginationProps={paginationProps}
          />
        </>
      )}
    </DetailSection>
  );
};

export interface AgentRunsTabProps {
  agentId: EntityId;
  canTestAgent: boolean;
  onStartTest: () => void;
}

/** Reads the runs itself, so the agent page reads them only with the tab open. */
export const AgentRunsTab: React.FC<AgentRunsTabProps> = ({
  agentId,
  canTestAgent,
  onStartTest,
}) => {
  const {
    planRuns,
    isLoading: isLoadingPlanRuns,
    fetchError: planRunsError,
    refetch: refetchPlanRuns,
  } = useFetchPlanRuns();
  const {
    agentTestRuns,
    isLoading: isLoadingTestRuns,
    fetchError: testRunsError,
    refetch: refetchTestRuns,
  } = useFetchAgentTestRuns(agentId);
  // A failed refresh keeps the runs already listed: no error then.
  return (
    <DetailSections>
      <StageRunsSection
        agentId={agentId}
        planRuns={planRuns}
        isLoading={isLoadingPlanRuns}
        fetchError={planRuns.length > 0 ? null : planRunsError}
        onRetry={() => void refetchPlanRuns()}
      />
      <TestRunsSection
        testRuns={agentTestRuns}
        isLoading={isLoadingTestRuns}
        fetchError={agentTestRuns.length > 0 ? null : testRunsError}
        onRetry={() => void refetchTestRuns()}
        canTestAgent={canTestAgent}
        onStartTest={onStartTest}
      />
    </DetailSections>
  );
};
