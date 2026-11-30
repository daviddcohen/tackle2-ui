import {
  EntityId,
  HubRef,
  PlanRun,
  RunStatus,
  StageAgentRun,
  StageRun,
  stageAgentRunFor,
  stageRunDurationSeconds,
} from "@app/agentic";
import { useFetchStageAgentRuns } from "@app/queries/agentic";

import { useSelectedApplication } from "../components/use-selected-application";

const NO_APPLICATIONS: HubRef[] = [];

/**
 * The stage's agent runs and the one the page shows. A run on one
 * application takes the stage's agent run even when it names no
 * application; a run on several shows the selected application's, never
 * another application's.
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
  // Each application's agent run status for the Select's options. A pending
  // stage has no agent runs: every application is pending.
  const applicationStatuses = new Map<number, RunStatus>(
    stageRun?.status === "Pending"
      ? applications.map((application) => [application.id, "Pending"])
      : agentRuns.flatMap((candidate) =>
          candidate.application != null
            ? [[candidate.application.id, candidate.phase]]
            : []
        )
  );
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
     * What the agent run views read: the shown agent run's own phase, which
     * in a run on several applications can differ from the stage's (the
     * worst one).
     */
    phase: agentRun?.phase ?? stageRun?.status ?? "Pending",
  };
};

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
 * stage began to wait; until it is known, and in a run on one application,
 * the stage's.
 */
export const shownRunOf = (
  stageRun: StageRun,
  agentRun?: StageAgentRun
): ShownRun =>
  agentRun != null
    ? {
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
      }
    : {
        status: stageRun.status,
        startedAt: stageRun.startedAt,
        durationSeconds: stageRunDurationSeconds(stageRun),
      };
