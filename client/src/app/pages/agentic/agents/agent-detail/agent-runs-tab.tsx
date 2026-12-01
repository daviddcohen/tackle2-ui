import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, generatePath } from "react-router-dom";
import { Button, Label, LabelGroup } from "@patternfly/react-core";
import { Table, Tbody, Td, Th, Thead, Tr } from "@patternfly/react-table";

import { DevPaths } from "@app/Paths";
import {
  AgentTestRun,
  EntityId,
  PlanRun,
  StageRun,
  isTerminalRunPhase,
  stageRunDurationSeconds,
  startedSortValue,
} from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { EmptyTextMessage } from "@app/components/EmptyTextMessage";
import { SimplePagination } from "@app/components/SimplePagination";
import {
  ConditionalTableBody,
  TableHeaderContentWithControls,
  TableRowContentWithControls,
} from "@app/components/TableControls";
import { AgenticFetchError } from "@app/components/agentic-fetch-error";
import { useLocalTableControls } from "@app/hooks/table-controls";
import { BreadcrumbEntry, breadcrumbTo } from "@app/hooks/useBreadcrumbs";
import { RunStatus } from "@app/pages/agentic/components/agentic-status";
import { useFetchAgentTestRuns, useFetchPlanRuns } from "@app/queries/agentic";
import { formatDuration } from "@app/utils/agentic";
import { formatTableDate } from "@app/utils/utils";

import {
  DetailSection,
  DetailSections,
  SectionEmpty,
} from "../../components/detail-section";

/** One stage this agent runs in one plan run. */
interface AgentStageRow {
  id: string;
  run: PlanRun;
  stageRun: StageRun;
}

/** The words for empty cells: never started, or a failed read. */
const useEmptyValues = () => {
  const { t } = useTranslation();
  return {
    notStarted: <EmptyTextMessage message={t("terms.notStarted")} />,
    unavailable: <EmptyTextMessage message={t("agentic.common.unavailable")} />,
  };
};

const StageRunsSection: React.FC<{
  agentId: EntityId;
  planRuns: PlanRun[];
  isLoading: boolean;
  fetchError: unknown;
  onRetry: () => void;
  linkCrumbs: BreadcrumbEntry[];
}> = ({ agentId, planRuns, isLoading, fetchError, onRetry, linkCrumbs }) => {
  const { t } = useTranslation();
  const { notStarted, unavailable } = useEmptyValues();
  const rows = React.useMemo<AgentStageRow[]>(
    () =>
      planRuns.flatMap((run) =>
        run.stageRuns
          .filter((stageRun) => stageRun.agent.id === agentId)
          .map((stageRun) => ({
            id: `${run.id}-${stageRun.stageId}`,
            run,
            stageRun,
          }))
      ),
    [planRuns, agentId]
  );
  // The plan runs list carries a stage's times only where the server
  // reports them on the workflow run (the Hub does not: only the run's own
  // page reads them, from its agent runs). Rather than two columns that
  // read Unavailable in every row, they are left out until a row has one.
  const hasTimes = rows.some(({ stageRun }) => stageRun.startedAt != null);

  const columnNames = {
    run: t("agentic.agentDetail.planRun"),
    stage: t("agentic.agentDetail.stage"),
    status: t("terms.status"),
    started: t("terms.started"),
    duration: t("agentic.stageRunsTable.duration"),
  };
  const tableControls = useLocalTableControls({
    tableName: "agent-stage-runs-table",
    idProperty: "id",
    items: rows,
    columnNames,
    isSortEnabled: true,
    sortableColumns: ["started"],
    initialSort: { columnKey: "started", direction: "desc" },
    // Without stage times the list is newest run first, each run's stages
    // in order; a stage its ended run never started sorts as the oldest.
    getSortValues: ({ run, stageRun }) => ({
      started: !hasTimes
        ? Date.parse(run.startedAt) || 0
        : isTerminalRunPhase(run.status) && stageRun.status === "Pending"
          ? 0
          : startedSortValue(stageRun.status, stageRun.startedAt),
    }),
    isPaginationEnabled: true,
    initialItemsPerPage: 10,
    // Without times the Started and Duration columns are left out.
    forceNumRenderedColumns: hasTimes
      ? undefined
      : Object.keys(columnNames).length - 2,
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
    <DetailSection
      title={
        isKnown && rows.length > 0
          ? t("agentic.agentDetail.planStagesTitleCount", {
              count: rows.length,
            })
          : t("agentic.agentDetail.planStagesTitle")
      }
      description={t("agentic.agentDetail.planStagesDescription")}
    >
      {isKnown && rows.length === 0 ? (
        <SectionEmpty>{t("agentic.agentDetail.planStagesEmpty")}</SectionEmpty>
      ) : (
        <>
          <Table
            {...tableProps}
            variant="compact"
            aria-label={t("agentic.agentDetail.planStagesTitle")}
          >
            <Thead>
              <Tr>
                <TableHeaderContentWithControls {...tableControls}>
                  <Th {...getThProps({ columnKey: "run" })} />
                  <Th {...getThProps({ columnKey: "stage" })} />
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
            {/* The runs are a second query: spinner or error, never a false empty. */}
            <ConditionalTableBody
              isLoading={isLoading}
              isError={fetchError != null}
              errorEmptyState={
                <AgenticFetchError error={fetchError} onRetry={onRetry} />
              }
              numRenderedColumns={numRenderedColumns}
            >
              <Tbody>
                {currentPageItems.map((row, rowIndex) => {
                  const { run, stageRun } = row;
                  const isPending = stageRun.status === "Pending";
                  const duration = stageRunDurationSeconds(stageRun);
                  return (
                    <Tr key={row.id} {...getTrProps({ item: row })}>
                      <TableRowContentWithControls
                        {...tableControls}
                        item={row}
                        rowIndex={rowIndex}
                      >
                        <Td {...getTdProps({ columnKey: "run" })}>
                          <Link
                            {...breadcrumbTo(
                              generatePath(DevPaths.planRunDetails, {
                                runId: run.id,
                              }),
                              "",
                              linkCrumbs
                            )}
                          >
                            {run.name}
                          </Link>
                        </Td>
                        <Td {...getTdProps({ columnKey: "stage" })}>
                          <Link
                            {...breadcrumbTo(
                              generatePath(DevPaths.stageRunDetails, {
                                runId: run.id,
                                stageId: stageRun.stageId,
                              }),
                              "",
                              linkCrumbs
                            )}
                          >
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
                          />
                        </Td>
                        {hasTimes && (
                          <>
                            <Td
                              modifier="nowrap"
                              {...getTdProps({ columnKey: "started" })}
                            >
                              {isPending
                                ? notStarted
                                : stageRun.startedAt
                                  ? formatTableDate(
                                      new Date(stageRun.startedAt)
                                    )
                                  : unavailable}
                            </Td>
                            <Td
                              modifier="nowrap"
                              {...getTdProps({ columnKey: "duration" })}
                            >
                              {duration != null
                                ? formatDuration(duration)
                                : isPending
                                  ? notStarted
                                  : unavailable}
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
          {rows.length > 10 && (
            <SimplePagination
              idPrefix="agent-stage-runs-table"
              isTop={false}
              paginationProps={paginationProps}
            />
          )}
        </>
      )}
    </DetailSection>
  );
};

/**
 * The skills a test run added to the agent's own, two shown and "{n} more"
 * for the rest, each a link to the skill (as the plans list Applications).
 */
const AddedSkillsCell: React.FC<{
  run: AgentTestRun;
  linkCrumbs: BreadcrumbEntry[];
}> = ({ run, linkCrumbs }) => {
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
              {...breadcrumbTo(
                generatePath(DevPaths.skillDetails, { skillId: skill.id }),
                "",
                linkCrumbs
              )}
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
  linkCrumbs: BreadcrumbEntry[];
}> = ({
  testRuns,
  isLoading,
  fetchError,
  onRetry,
  canTestAgent,
  onStartTest,
  linkCrumbs,
}) => {
  const { t } = useTranslation();
  const { notStarted, unavailable } = useEmptyValues();
  // Added skills only where a test run can take them.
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
    initialItemsPerPage: 10,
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
    <DetailSection
      title={
        isKnown && testRuns.length > 0
          ? t("agentic.agentDetail.testRunsTitleCount", {
              count: testRuns.length,
            })
          : t("agentic.agentDetail.testRunsTitle")
      }
      description={
        hasAddedSkills
          ? t("agentic.agentDetail.testRunsDescription")
          : t("agentic.agentDetail.testRunsDescriptionOwnSkills")
      }
    >
      {isKnown && testRuns.length === 0 ? (
        <SectionEmpty
          action={
            canTestAgent ? (
              <Button variant="link" isInline onClick={onStartTest}>
                {t("agentic.agentDetail.testRunsStart")}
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
            variant="compact"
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
                          {...breadcrumbTo(
                            generatePath(DevPaths.agentTestRunDetails, {
                              agentId: run.agent.id,
                              runId: run.id,
                            }),
                            "",
                            linkCrumbs
                          )}
                        >
                          {run.name}
                        </Link>
                      </Td>
                      <Td {...getTdProps({ columnKey: "application" })}>
                        {run.application != null ? (
                          <Link
                            {...breadcrumbTo(
                              generatePath(DevPaths.applicationDetails, {
                                applicationId: String(run.application.id),
                              }),
                              "",
                              linkCrumbs
                            )}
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
                          <AddedSkillsCell run={run} linkCrumbs={linkCrumbs} />
                        </Td>
                      )}
                      <Td
                        modifier={run.waitingReason == null ? "nowrap" : "wrap"}
                        {...getTdProps({ columnKey: "status" })}
                      >
                        {/* A run that has not started says why it waits. */}
                        <RunStatus
                          status={run.phase}
                          supportingText={run.waitingReason}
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
          {testRuns.length > 10 && (
            <SimplePagination
              idPrefix="agent-test-runs-table"
              isTop={false}
              paginationProps={paginationProps}
            />
          )}
        </>
      )}
    </DetailSection>
  );
};

export interface AgentRunsTabProps {
  agentId: EntityId;
  /** With the agent run scope: the empty test runs say how to start one. */
  canTestAgent: boolean;
  /** Opens Test agent for a new test run. */
  onStartTest: () => void;
  linkCrumbs: BreadcrumbEntry[];
}

/**
 * The Runs tab: the stages this agent runs in plan runs, and its test runs,
 * as two sections. No toolbar; each table paginates only above 10 rows. The
 * tab reads the runs itself, so the agent page reads them only once the tab
 * is opened.
 */
export const AgentRunsTab: React.FC<AgentRunsTabProps> = ({
  agentId,
  canTestAgent,
  onStartTest,
  linkCrumbs,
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
        linkCrumbs={linkCrumbs}
      />
      <TestRunsSection
        testRuns={agentTestRuns}
        isLoading={isLoadingTestRuns}
        fetchError={agentTestRuns.length > 0 ? null : testRunsError}
        onRetry={() => void refetchTestRuns()}
        canTestAgent={canTestAgent}
        onStartTest={onStartTest}
        linkCrumbs={linkCrumbs}
      />
    </DetailSections>
  );
};
