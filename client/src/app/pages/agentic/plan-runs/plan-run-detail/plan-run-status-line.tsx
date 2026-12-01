import * as React from "react";
import { useTranslation } from "react-i18next";

import { PlanRun, getCurrentStage, getOrderedStageRuns } from "@app/agentic";
import { formatDate } from "@app/utils/utils";

import { RunStatusLine } from "../components/run-page-layout";

/**
 * Where the run is: a pending run waits for its
 * first stage (or says why it has not started, such as its plan not being
 * Ready), a held one says why it does not move, a succeeded one says when
 * it started and completed, any other names its current stage and its
 * start. A pending run's `startedAt` is not a start
 * (`docs/agentic-handoff.md` section 8), so it is not shown.
 */
export const PlanRunStatusLine: React.FC<{
  planRun: PlanRun;
  /** Takes focus after a decision, when the alert that had it goes. */
  focusRef?: React.Ref<HTMLDivElement>;
}> = ({ planRun, focusRef }) => {
  const { t } = useTranslation();
  const started = formatDate(new Date(planRun.startedAt));
  if (planRun.status === "Pending") {
    const first = getOrderedStageRuns(planRun)[0];
    return (
      <RunStatusLine status={planRun.status} focusRef={focusRef}>
        {planRun.waitingReason != null
          ? t("agentic.common.waitingToStartReason", {
              reason: planRun.waitingReason,
            })
          : first != null
            ? t("agentic.planRun.waitingToStart", { stage: first.name })
            : undefined}
      </RunStatusLine>
    );
  }
  if (planRun.heldReason != null) {
    return (
      <RunStatusLine status={planRun.status} focusRef={focusRef}>
        {t("agentic.common.heldReason", { reason: planRun.heldReason })}
      </RunStatusLine>
    );
  }
  if (planRun.status === "Succeeded" && planRun.completedAt) {
    return (
      <RunStatusLine status={planRun.status} focusRef={focusRef}>
        {t("agentic.planRun.startedAndCompleted", {
          started,
          completed: formatDate(new Date(planRun.completedAt)),
        })}
      </RunStatusLine>
    );
  }
  const current = getCurrentStage(planRun);
  return (
    <RunStatusLine status={planRun.status} focusRef={focusRef}>
      {current != null
        ? t("agentic.planRun.stageAndStarted", {
            stage: t("agentic.common.stagePosition", {
              position: current.position,
              total: current.total,
              stage: current.stageRun.name,
            }),
            started,
          })
        : t("agentic.planRun.startedAt", { started })}
    </RunStatusLine>
  );
};
