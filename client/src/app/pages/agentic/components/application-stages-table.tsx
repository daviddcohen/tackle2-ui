import * as React from "react";
import { useTranslation } from "react-i18next";
import { Content } from "@patternfly/react-core";
import textStyles from "@patternfly/react-styles/css/utilities/Text/text";
import { Table, Tbody, Td, Th, Thead, Tr } from "@patternfly/react-table";

import {
  ApplicationMigrationStageExecution,
  durationFallbackKey,
} from "@app/agentic";
import { EmptyTextMessage } from "@app/components/EmptyTextMessage";
import { formatTableDate } from "@app/utils/utils";

import { RunStatus } from "./agentic-status";

export interface ApplicationStagesTableProps {
  /**
   * An application's stage executions. They carry no stage id or agent, so
   * stage names are text, never links by name.
   */
  stages: ApplicationMigrationStageExecution[];
  /** The run has ended: a stage that never ran reads "Not run". */
  runEnded?: boolean;
}

/**
 * The stages of an application's migration (its Migration tab): # · Stage
 * (with the server's `summary` as a subtle line) · Status · Completed.
 */
export const ApplicationStagesTable: React.FC<ApplicationStagesTableProps> = ({
  stages,
  runEnded,
}) => {
  const { t } = useTranslation();
  const columns = {
    order: t("agentic.stageRunsTable.order"),
    stage: t("agentic.entity.stage"),
    status: t("terms.status"),
    completed: t("terms.completed"),
  };
  return (
    <Table aria-label={t("agentic.stageRunsTable.label")} variant="compact">
      <Thead>
        <Tr>
          <Th modifier="fitContent">{columns.order}</Th>
          <Th>{columns.stage}</Th>
          <Th modifier="fitContent">{columns.status}</Th>
          <Th modifier="fitContent">{columns.completed}</Th>
        </Tr>
      </Thead>
      <Tbody>
        {stages.map((stage, index) => (
          <Tr key={`${index}-${stage.stageName}`}>
            <Td dataLabel={columns.order}>{index + 1}</Td>
            <Td dataLabel={columns.stage}>
              {stage.stageName}
              {stage.summary && (
                <Content
                  component="small"
                  className={textStyles.textColorSubtle}
                >
                  {stage.summary}
                </Content>
              )}
            </Td>
            <Td dataLabel={columns.status} modifier="nowrap">
              <RunStatus status={stage.phase} runEnded={runEnded} />
            </Td>
            <Td dataLabel={columns.completed} modifier="nowrap">
              {stage.completedAt ? (
                formatTableDate(new Date(stage.completedAt))
              ) : (
                // Not started, not finished yet, or (an ended stage without
                // its time) unavailable: the same reasons as a duration.
                <EmptyTextMessage
                  message={t(durationFallbackKey(stage.phase))}
                />
              )}
            </Td>
          </Tr>
        ))}
      </Tbody>
    </Table>
  );
};
