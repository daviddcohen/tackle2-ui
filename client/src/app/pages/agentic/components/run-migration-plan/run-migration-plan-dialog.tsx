import * as React from "react";

import { EntityRef, PlanRun } from "@app/agentic";
import { compareRunCreation } from "@app/agentic/adapters";
import { Ref } from "@app/api/models";
import { useHasSomeScopes } from "@app/auth";
import { agenticWorkflowRunsCreateScopes } from "@app/scopes";

import { RunMigrationPlanModal } from "./run-migration-plan-modal";
import { RunAgainRun } from "./run-row-plans";
import { useStartMigrations } from "./use-start-migrations";

export interface RunMigrationPlanOpenOptions {
  /** Opened from this plan's page: the plan is fixed. */
  plan?: EntityRef;
  /** Run again: what each application's earlier run ran, by application id. */
  rerun?: ReadonlyMap<number, RunAgainRun>;
}

/**
 * What run again opens with: each application's latest run in `runs`. It runs
 * on the same plan, model and target profile. The dialog leaves out, for every
 * run of a plan, each skill that any of the plan's runs here left out.
 */
export const runAgainOptions = (
  runs: readonly PlanRun[]
): RunMigrationPlanOpenOptions => {
  const rerun = new Map<number, RunAgainRun>();
  // In order, so an application's latest run is the one that stays.
  const inOrder = [...runs].sort(compareRunCreation);
  inOrder.forEach((run) => {
    const { application, plan, modelId, targetProfile, excludedSkills } = run;
    if (application == null) return;
    rerun.set(application.id, {
      plan,
      modelId,
      ...(targetProfile !== undefined
        ? {
            targetProfile:
              targetProfile === null
                ? null
                : { id: targetProfile.id, name: targetProfile.name },
          }
        : {}),
      excludedSkills: (excludedSkills ?? []).map(({ id }) => id),
    });
  });
  return { rerun };
};

interface RunMigrationPlanDialogOptions {
  /** Called once every run started, before the page moves to them. */
  onStarted?: () => void;
  /**
   * Called as the dialog opens and closes, for a page that must stay while
   * it is open. Pass a stable function.
   */
  onOpenChange?: (isOpen: boolean) => void;
}

/**
 * The "Run migration plan" dialog of every page that offers it. `open` is
 * undefined for a user who cannot start runs, so callers render no trigger.
 * Its first argument, the candidates (undefined: every application), is
 * required so `open` cannot be passed as a click handler.
 */
export const useRunMigrationPlanDialog = ({
  onStarted,
  onOpenChange,
}: RunMigrationPlanDialogOptions = {}) => {
  const canRun = useHasSomeScopes(agenticWorkflowRunsCreateScopes);
  const [opened, setOpened] = React.useState<
    { applications?: Ref[] } & RunMigrationPlanOpenOptions
  >();
  const isOpen = opened != null;
  React.useEffect(() => {
    if (!isOpen) return;
    onOpenChange?.(true);
    return () => onOpenChange?.(false);
  }, [isOpen, onOpenChange]);
  const { startMigrations, isStarting, progress } = useStartMigrations(() => {
    setOpened(undefined);
    onStarted?.();
  });

  return {
    open: canRun
      ? (
          applications: Ref[] | undefined,
          options: RunMigrationPlanOpenOptions = {}
        ) => setOpened({ applications, ...options })
      : undefined,
    modal: isOpen ? (
      <RunMigrationPlanModal
        applications={opened.applications}
        plan={opened.plan}
        rerun={opened.rerun}
        isStarting={isStarting}
        progress={progress}
        onClose={() => setOpened(undefined)}
        onStart={startMigrations}
      />
    ) : null,
  };
};
