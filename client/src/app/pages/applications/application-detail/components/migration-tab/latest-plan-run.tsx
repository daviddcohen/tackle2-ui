import * as React from "react";
import { useTranslation } from "react-i18next";
import { Stack, StackItem } from "@patternfly/react-core";

import { PlanRun, StageAgentRun, isTerminalRunPhase } from "@app/agentic";
import { StatusReason } from "@app/pages/agentic/components/agentic-status";
import { DetailSection } from "@app/pages/agentic/components/detail-section";
import { PlanRunStagesTable } from "@app/pages/agentic/components/plan-run-stages-table";
import {
  LiveApprovalStagesAlert,
  useLiveApprovalStages,
} from "@app/pages/agentic/components/stage-attention-alert";
import { planRunPath, stageRunPath } from "@app/pages/agentic/paths";
import {
  PlanRunFacts,
  planRunStarted,
  planRunStatusLineDetail,
} from "@app/pages/agentic/plan-runs/components/plan-run-summary";
import { RunStatusLine } from "@app/pages/agentic/plan-runs/components/run-page-layout";

import { RunUnavailableAlert } from "./run-unavailable-alert";

/** This heading gets the focus after the user approves or rejects a stage. */
export const LATEST_PLAN_RUN_HEADING_ID = "latest-plan-run-heading";

export const LatestPlanRun: React.FC<{
  runName?: string;
  /** Undefined until the run is read, or when it cannot be read. */
  planRun?: PlanRun;
  agentRuns: {
    agentRuns: StageAgentRun[];
    isLoading: boolean;
    isUnavailable: boolean;
  };
  /**
   * Shown when the run needs a person. The status line then leaves out the
   * reason, so that it is not shown twice.
   */
  alert?: React.ReactNode;
  branchUrl?: string;
  children?: React.ReactNode;
}> = ({ runName, planRun, agentRuns, alert, branchUrl, children }) => {
  const { t } = useTranslation();
  const liveStages = useLiveApprovalStages(planRun);
  let held: React.ReactNode;
  if (planRun != null && !isTerminalRunPhase(planRun.status)) {
    if (planRun.heldReason != null) {
      held = (
        <StatusReason
          term={t("agentic.execution.onHold")}
          reason={planRun.heldReason}
        />
      );
    } else if (planRun.waitingReason != null) {
      held = (
        <StatusReason
          term={t("agentic.execution.waitingToStart")}
          reason={planRun.waitingReason}
        />
      );
    }
  }
  return (
    <DetailSection
      headingId={LATEST_PLAN_RUN_HEADING_ID}
      title={t("agentic.execution.latestPlanRun")}
    >
      {runName != null &&
        (planRun != null ? (
          <Stack hasGutter>
            <StackItem>
              <RunStatusLine
                status={planRun.status}
                details={[
                  alert == null
                    ? planRunStatusLineDetail(t, planRun)
                    : undefined,
                  held,
                  planRunStarted(t, planRun),
                ]}
              />
            </StackItem>
            {alert != null && <StackItem>{alert}</StackItem>}
            {liveStages.length > 0 && (
              <StackItem>
                <LiveApprovalStagesAlert
                  stageRuns={liveStages}
                  stageTo={(stageRun) =>
                    stageRunPath(planRun.name, stageRun.stageId)
                  }
                />
              </StackItem>
            )}
            <StackItem>
              <PlanRunFacts
                run={planRun}
                context="application"
                branchUrl={branchUrl}
              />
            </StackItem>
            <StackItem>
              <PlanRunStagesTable planRun={planRun} agentRuns={agentRuns} />
            </StackItem>
          </Stack>
        ) : (
          <RunUnavailableAlert to={planRunPath(runName)} />
        ))}
      {children}
    </DetailSection>
  );
};
