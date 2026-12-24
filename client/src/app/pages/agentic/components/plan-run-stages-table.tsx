import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, generatePath } from "react-router";
import { Table, Tbody, Td, Th, Thead, Tr } from "@patternfly/react-table";

import { DevPaths } from "@app/Paths";
import {
  PlanRun,
  StageAgentRun,
  StageRun,
  getOrderedStageRuns,
  isTerminalRunPhase,
  stageAgentRunsOf,
  stageRunDurationSeconds,
} from "@app/agentic";
import { EmptyTextMessage } from "@app/components/EmptyTextMessage";
import { formatTableDate } from "@app/utils/utils";

import { stageRunPath } from "../paths";

import { ContextUsage } from "./agent-run/context-usage";
import { RunStatus } from "./agentic-status";
import { DurationValue } from "./duration-value";

export interface StageAgentRunsState {
  agentRuns: StageAgentRun[];
  isLoading: boolean;
  isUnavailable: boolean;
}

export const hasAgentRun = (stageRun: StageRun) =>
  stageRun.status !== "Pending" || stageRun.starting === true;

export interface PlanRunStagesTableProps {
  planRun: PlanRun;
  /** Adds the Context window column. */
  agentRuns?: StageAgentRunsState;
}

export const PlanRunStagesTable: React.FC<PlanRunStagesTableProps> = ({
  planRun,
  agentRuns,
}) => {
  const { t } = useTranslation();
  const columns = {
    order: t("agentic.stageRunsTable.order"),
    stage: t("terms.stage"),
    agent: t("terms.agent"),
    status: t("terms.status"),
    started: t("terms.started"),
    duration: t("terms.duration"),
    context: t("agentic.agentRun.context.title"),
  };
  const runEnded = isTerminalRunPhase(planRun.status);
  return (
    <Table aria-label={t("terms.stages")} variant="compact">
      <Thead>
        <Tr>
          <Th modifier="fitContent">{columns.order}</Th>
          <Th width={25}>{columns.stage}</Th>
          <Th width={25}>{columns.agent}</Th>
          <Th modifier="fitContent">{columns.status}</Th>
          <Th modifier="fitContent">{columns.started}</Th>
          <Th modifier="fitContent">{columns.duration}</Th>
          {agentRuns != null && (
            <Th width={15} modifier="nowrap">
              {columns.context}
            </Th>
          )}
        </Tr>
      </Thead>
      <Tbody>
        {getOrderedStageRuns(planRun).map((stageRun) => (
          <Tr key={stageRun.stageId}>
            <Td dataLabel={columns.order}>{stageRun.order}</Td>
            <Td dataLabel={columns.stage}>
              <Link to={stageRunPath(planRun.name, stageRun.stageId)}>
                {stageRun.name}
              </Link>
            </Td>
            <Td dataLabel={columns.agent}>
              <Link
                to={generatePath(DevPaths.agentDetails, {
                  agentId: stageRun.agent.id,
                })}
              >
                {stageRun.agent.name}
              </Link>
            </Td>
            <Td dataLabel={columns.status} modifier="nowrap">
              <RunStatus status={stageRun.status} runEnded={runEnded} />
            </Td>
            {/* A stage that never ran leaves this cell empty, because its
                status already reads "Not run". */}
            <Td
              dataLabel={
                runEnded && stageRun.status === "Pending"
                  ? undefined
                  : columns.started
              }
              modifier="nowrap"
            >
              {runEnded &&
              stageRun.status === "Pending" ? null : stageRun.startedAt ? (
                formatTableDate(new Date(stageRun.startedAt))
              ) : (
                // Any other stage has started, but the Hub did not report when.
                <EmptyTextMessage
                  message={t(
                    stageRun.status === "Pending"
                      ? "terms.notStarted"
                      : "agentic.common.unavailable"
                  )}
                />
              )}
            </Td>
            <Td
              dataLabel={
                stageRun.status !== "Pending" ? columns.duration : undefined
              }
              modifier="nowrap"
            >
              {stageRun.status !== "Pending" && (
                <DurationValue
                  seconds={stageRunDurationSeconds(stageRun)}
                  phase={stageRun.status}
                />
              )}
            </Td>
            {agentRuns != null && (
              <Td
                dataLabel={
                  stageRun.status !== "Pending" ? columns.context : undefined
                }
                modifier="nowrap"
              >
                {stageRun.status !== "Pending" && (
                  <ContextUsage
                    stageName={stageRun.name}
                    phase={stageRun.status}
                    usage={
                      stageAgentRunsOf(agentRuns.agentRuns, stageRun.stageId)[0]
                        ?.usage
                    }
                    isLoading={agentRuns.isLoading}
                    isUnavailable={agentRuns.isUnavailable}
                  />
                )}
              </Td>
            )}
          </Tr>
        ))}
      </Tbody>
    </Table>
  );
};
