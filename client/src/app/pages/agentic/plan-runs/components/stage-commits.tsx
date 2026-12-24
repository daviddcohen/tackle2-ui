import * as React from "react";
import { useTranslation } from "react-i18next";

import {
  RunStatus,
  StageRun,
  isAwaitingDecision,
  isTerminalRunPhase,
} from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { EmptyTextMessage } from "@app/components/EmptyTextMessage";

import { CommitsTable } from "../../components/commits-table";
import { DetailSection, SectionEmpty } from "../../components/detail-section";

const COMMITS_HEADING_ID = "stage-run-commits-heading";

/** Only a stage that is done can say that it has no commits. */
const isFinished = (phase: RunStatus) =>
  isTerminalRunPhase(phase) || isAwaitingDecision(phase);

export const StageCommits: React.FC<{
  stageRun: StageRun;
  phase?: RunStatus;
}> = ({ stageRun, phase = stageRun.status }) => {
  const { t } = useTranslation();
  if (!capabilities.runResults) return null;
  const reported = stageRun.commits;
  const commits = phase === "Pending" ? (reported ?? []) : reported;
  return (
    <DetailSection
      headingId={COMMITS_HEADING_ID}
      title={t("agentic.planRun.commits")}
    >
      {commits == null ? (
        <EmptyTextMessage message={t("agentic.common.unavailable")} />
      ) : commits.length > 0 ? (
        <CommitsTable commits={commits} />
      ) : (
        <SectionEmpty>
          {isFinished(phase)
            ? t("agentic.stageRun.commitsEmptyFinished")
            : t("agentic.stageRun.commitsEmpty")}
        </SectionEmpty>
      )}
    </DetailSection>
  );
};
