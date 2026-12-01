import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, generatePath } from "react-router-dom";
import { Table, Tbody, Td, Th, Thead, Tr } from "@patternfly/react-table";

import { DevPaths } from "@app/Paths";
import {
  EntityId,
  StageAgentRun,
  StageRun,
  inStageOrder,
  stageAgentRunsOf,
  stageApplicationCount,
  stageRunDurationSeconds,
} from "@app/agentic";
import { EmptyTextMessage } from "@app/components/EmptyTextMessage";
import { LinkTarget } from "@app/hooks/useBreadcrumbs";
import { formatTableDate } from "@app/utils/utils";

import {
  ContextUsageCell,
  ContextUsageCellProps,
} from "./agent-run/context-usage";
import { contextPercent } from "./agent-run/usage-format";
import { RunStatus } from "./agentic-status";
import { DurationValue } from "./duration-value";

/** The agent runs behind the stages, for the Context column. */
export interface StageAgentRunsState {
  agentRuns: StageAgentRun[];
  isLoading: boolean;
  /** The agent runs could not be read. */
  isUnavailable: boolean;
  /**
   * How many applications the run is on. Above one, a stage has one agent
   * run per application and the Context column shows the fullest one.
   */
  applicationCount?: number;
}

/**
 * What the Context cell shows for one stage. One agent run: its reading.
 * Several (one per application): the fullest one's reading, read as "Up to",
 * with the lowest and how many applications reported, so the cell never
 * passes one application's reading off as the stage's.
 */
const stageContext = (
  stageAgentRuns: StageAgentRun[],
  applicationCount: number
): Pick<ContextUsageCellProps, "usage" | "several"> => {
  const readings = stageAgentRuns
    .map((agentRun) => ({
      usage: agentRun.usage,
      percent: contextPercent(agentRun.usage),
    }))
    .filter(
      (
        reading
      ): reading is { usage: StageAgentRun["usage"]; percent: number } =>
        reading.percent != null
    );
  if (applicationCount < 2 || readings.length === 0) {
    return { usage: (readings[0] ?? stageAgentRuns[0])?.usage };
  }
  const fullest = readings.reduce((a, b) => (b.percent > a.percent ? b : a));
  return {
    usage: fullest.usage,
    several: {
      lowestPercent: Math.min(...readings.map((reading) => reading.percent)),
      reported: readings.length,
      applications: applicationCount,
    },
  };
};

export interface PlanRunStagesTableProps {
  /** The run's stage snapshot; rendered in stage order. */
  stageRuns: StageRun[];
  runId: EntityId;
  /** Builds a link with the caller's breadcrumb trail. */
  linkTo: (pathname: string, search?: string) => LinkTarget;
  /** The stages' agent runs, for the Context column. */
  agentRuns: StageAgentRunsState;
  /** The run has ended: a stage that never ran reads "Not run". */
  runEnded?: boolean;
}

/**
 * The Stages table of a plan run: # · Stage (link to the stage page) ·
 * Agent · Status · Started · Duration · Context.
 */
export const PlanRunStagesTable: React.FC<PlanRunStagesTableProps> = ({
  stageRuns,
  runId,
  linkTo,
  agentRuns,
  runEnded,
}) => {
  const { t } = useTranslation();
  const columns = {
    order: t("agentic.stageRunsTable.order"),
    stage: t("agentic.entity.stage"),
    agent: t("agentic.entity.agent"),
    status: t("terms.status"),
    started: t("terms.started"),
    duration: t("agentic.stageRunsTable.duration"),
    context: t("agentic.planRun.context"),
  };
  const several = (agentRuns.applicationCount ?? 1) > 1;
  return (
    <Table aria-label={t("agentic.stageRunsTable.label")} variant="compact">
      <Thead>
        <Tr>
          <Th modifier="fitContent">{columns.order}</Th>
          <Th width={25}>{columns.stage}</Th>
          <Th width={25}>{columns.agent}</Th>
          <Th modifier="fitContent">{columns.status}</Th>
          <Th modifier="fitContent">{columns.started}</Th>
          <Th modifier="fitContent">{columns.duration}</Th>
          <Th
            // "Up to 88% (2 of 3 reported)" needs more room by its bar.
            width={several ? 20 : 15}
            modifier="nowrap"
            info={{
              popover: several
                ? `${t("agentic.planRun.contextHelp")} ${t(
                    "agentic.planRun.contextHelpSeveral"
                  )}`
                : t("agentic.planRun.contextHelp"),
              ariaLabel: t("agentic.planRun.contextHelpLabel"),
              popoverProps: {
                "aria-label": t("agentic.agentRun.context.title"),
                closeBtnAriaLabel: t("actions.close"),
              },
            }}
          >
            {columns.context}
          </Th>
        </Tr>
      </Thead>
      <Tbody>
        {inStageOrder(stageRuns).map((stageRun) => {
          // Counted over the applications that ran the stage or still can.
          const context = stageContext(
            stageAgentRunsOf(agentRuns.agentRuns, stageRun.stageId),
            stageApplicationCount(stageRun, agentRuns.applicationCount ?? 1)
          );
          return (
            <Tr key={stageRun.stageId}>
              <Td dataLabel={columns.order}>{stageRun.order}</Td>
              <Td dataLabel={columns.stage}>
                <Link
                  {...linkTo(
                    generatePath(DevPaths.stageRunDetails, {
                      runId,
                      stageId: stageRun.stageId,
                    })
                  )}
                >
                  {stageRun.name}
                </Link>
              </Td>
              <Td dataLabel={columns.agent}>
                <Link
                  {...linkTo(
                    generatePath(DevPaths.agentDetails, {
                      agentId: stageRun.agent.id,
                    })
                  )}
                >
                  {stageRun.agent.name}
                </Link>
              </Td>
              <Td dataLabel={columns.status} modifier="nowrap">
                <RunStatus status={stageRun.status} runEnded={runEnded} />
              </Td>
              <Td dataLabel={columns.started} modifier="nowrap">
                {stageRun.startedAt ? (
                  formatTableDate(new Date(stageRun.startedAt))
                ) : (
                  // Only a pending stage has not started; any other stage
                  // has, and the Hub did not report when.
                  <EmptyTextMessage
                    message={t(
                      stageRun.status === "Pending"
                        ? "terms.notStarted"
                        : "agentic.common.unavailable"
                    )}
                  />
                )}
              </Td>
              <Td dataLabel={columns.duration} modifier="nowrap">
                <DurationValue
                  seconds={stageRunDurationSeconds(stageRun)}
                  phase={stageRun.status}
                />
              </Td>
              {/* One line, like Started: the cell turns from "Not reported
                  yet" into a bar without changing the row height. */}
              <Td dataLabel={columns.context} modifier="nowrap">
                <ContextUsageCell
                  stageName={stageRun.name}
                  phase={stageRun.status}
                  usage={context.usage}
                  several={context.several}
                  isLoading={agentRuns.isLoading}
                  isUnavailable={agentRuns.isUnavailable}
                />
              </Td>
            </Tr>
          );
        })}
      </Tbody>
    </Table>
  );
};
