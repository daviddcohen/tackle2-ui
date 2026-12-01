import {
  EntityId,
  HubRef,
  PlanRun,
  RunStatus,
  StageAgentRun,
  StageApplicationStatus,
  StageRun,
  isTerminalRunPhase,
  stageAgentRunFor,
  stageApplicationStatusOf,
  stageRunDurationSeconds,
} from "@app/agentic";
import { useFetchStageAgentRuns } from "@app/queries/agentic";

import { useSelectedApplication } from "../components/use-selected-application";

const NO_APPLICATIONS: HubRef[] = [];

/** An application's status for the stage, as the page reads it. */
export interface ApplicationStageStatus {
  status: RunStatus;
  /** Its own run has ended: a Pending status reads "Not run". */
  runEnded: boolean;
}

/**
 * The stage's agent runs and the one the page shows. A run on one
 * application takes the stage's agent run even when it names no
 * application; a run on several shows the selected application's, never
 * another application's. An application without an agent run for the
 * stage reads its own part of it (`StageRun.applicationStatuses`): one
 * whose run ended before the stage never runs it.
 */
export const useStageAgentRun = ({
  runId,
  stageId,
  planRun,
  stageRun,
}: {
  runId: EntityId;
  stageId: string;
  planRun?: PlanRun;
  stageRun?: StageRun;
}) => {
  const {
    agentRuns,
    isLoading,
    fetchError,
    refetch,
    lastUpdatedAt: updatedAt,
  } = useFetchStageAgentRuns(runId, stageId, planRun?.status);
  const applications = planRun?.applications ?? NO_APPLICATIONS;
  const { isSeveral, selectedId, select } = useSelectedApplication({
    applications,
    stageAgentRuns: agentRuns,
    isReady: stageRun != null && !isLoading,
  });
  const agentRun = isSeveral
    ? stageAgentRunFor(agentRuns, selectedId)
    : (stageAgentRunFor(agentRuns, selectedId) ?? agentRuns[0]);
  const runEnded = planRun != null && isTerminalRunPhase(planRun.status);
  // Each application's status for the Select's options: its agent run's,
  // else its own part of the stage. Without parts, a pending stage has no
  // agent runs: every application is pending.
  const statusOf = (
    applicationId: number
  ): ApplicationStageStatus | undefined => {
    const part =
      stageRun != null
        ? stageApplicationStatusOf(stageRun, applicationId)
        : undefined;
    const phase = stageAgentRunFor(agentRuns, applicationId)?.phase;
    if (phase != null) {
      return { status: phase, runEnded: part?.runEnded ?? runEnded };
    }
    if (part != null) return partStatus(part);
    return stageRun?.status === "Pending"
      ? { status: "Pending", runEnded }
      : undefined;
  };
  const applicationStatuses = new Map(
    applications.flatMap((application) => {
      const status = statusOf(application.id);
      return status != null ? [[application.id, status] as const] : [];
    })
  );
  const own =
    stageRun != null && isSeveral
      ? stageApplicationStatusOf(stageRun, selectedId)
      : undefined;
  const phase: RunStatus =
    agentRun?.phase ?? own?.status ?? stageRun?.status ?? "Pending";
  const shownRunEnded = own?.runEnded ?? runEnded;
  // The selected application's part (in a run on one, the run's), which
  // carries its own run's hold on the stage it is held at. Without parts,
  // the run's hold while the application is at this stage: it runs or
  // waits, or its agent run is starting.
  const shownPart =
    stageRun != null
      ? stageApplicationStatusOf(stageRun, selectedId)
      : undefined;
  const isHeldHere =
    shownPart != null
      ? shownPart.heldReason != null
      : !isTerminalRunPhase(phase) && (phase !== "Pending" || agentRun != null);
  const shownHeldReason = shownPart?.heldReason ?? planRun?.heldReason;
  return {
    agentRuns,
    isLoading,
    /** The agent runs could not be read. */
    isUnavailable: fetchError != null,
    refetch,
    updatedAt,
    isSeveral,
    selectedId,
    select,
    applicationStatuses,
    agentRun,
    /**
     * The selected application's own part of the stage, in a run on
     * several applications that tells them apart.
     */
    ownPart: own,
    /**
     * What the agent run views read: the shown agent run's own phase, which
     * in a run on several applications can differ from the stage's (the
     * worst one), else the selected application's own part.
     */
    phase,
    /**
     * The selected application's run (in a run on one application, the
     * run) has ended: a Pending stage reads "Not run".
     */
    runEnded: shownRunEnded,
    /**
     * Why the selected application's run, started, neither advances nor
     * ends (`StageApplicationStatus.heldReason`, such as its migration plan
     * turning not Ready or the stage's AgentRun failing to be created),
     * while it is held at this stage and its agent run there has not ended.
     * When the hold comes from the stage's own Agent, the controller keeps
     * the agent run Running, even once its pod has ended; when another
     * stage's Agent holds the plan, the agent run ends as usual and its
     * stage page says nothing of the hold (the plan run page does).
     */
    heldReason:
      shownHeldReason != null &&
      !shownRunEnded &&
      isHeldHere &&
      !isTerminalRunPhase(phase)
        ? shownHeldReason
        : undefined,
  };
};

const partStatus = (part: StageApplicationStatus): ApplicationStageStatus => ({
  status: part.status,
  runEnded: part.runEnded,
});

export type StageAgentRunSelection = ReturnType<typeof useStageAgentRun>;

/** The status, start and duration the stage page's header and facts show. */
export interface ShownRun {
  status: RunStatus;
  startedAt?: string;
  durationSeconds?: number;
}

/**
 * In a run on several applications the status line and Duration are the
 * selected application's agent run (`agentRun`), whose time stops when the
 * stage began to wait. Without one, its own part of the stage (`ownPart`),
 * with no start: it has not started. Until either is known, and in a run
 * on one application, the stage's.
 */
export const shownRunOf = (
  stageRun: StageRun,
  agentRun?: StageAgentRun,
  ownPart?: StageApplicationStatus
): ShownRun => {
  if (agentRun != null) {
    return {
      status: agentRun.phase,
      startedAt: agentRun.startedAt,
      durationSeconds: stageRunDurationSeconds({
        status: agentRun.phase,
        startedAt: agentRun.startedAt,
        completedAt: agentRun.completedAt,
        awaitingSince:
          agentRun.phase === "AwaitingApproval"
            ? stageRun.awaitingSince
            : undefined,
      }),
    };
  }
  if (ownPart != null) return { status: ownPart.status };
  return {
    status: stageRun.status,
    startedAt: stageRun.startedAt,
    durationSeconds: stageRunDurationSeconds(stageRun),
  };
};
