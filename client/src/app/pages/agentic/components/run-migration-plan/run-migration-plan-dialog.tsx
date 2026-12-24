import { EntityRef, PlanRun } from "@app/agentic";
import { Ref } from "@app/api/models";

export interface RunMigrationPlanOpenOptions {
  /** Opened from this plan's page: the plan is fixed. */
  plan?: EntityRef;
}

/** Run again opens nothing until the dialog is here. */
export const runAgainOptions = (
  _runs: readonly PlanRun[]
): RunMigrationPlanOpenOptions => ({});

interface RunMigrationPlanDialogOptions {
  onStarted?: () => void;
  onOpenChange?: (isOpen: boolean) => void;
}

/** No dialog yet: `open` is undefined, so no page shows a button for it. */
export const useRunMigrationPlanDialog = (
  _options: RunMigrationPlanDialogOptions = {}
): {
  open?: (
    applications: Ref[] | undefined,
    options?: RunMigrationPlanOpenOptions
  ) => void;
  modal: React.ReactNode;
} => ({ open: undefined, modal: null });
