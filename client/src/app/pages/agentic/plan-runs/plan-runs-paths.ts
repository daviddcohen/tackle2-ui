export const planRunsPersistenceKeyPrefix = "planRuns";

export const planRunsFilterKeys = {
  name: "name",
  application: "application",
  archetype: "archetype",
  plan: "plan",
  status: "status",
  stage: "stage",
} as const;

/**
 * Tells the page to focus its heading, because the dialog that had focus is
 * gone.
 */
export const startedRunsState = { isFromStart: true } as const;

export const isFromStart = (state: unknown) =>
  (state as Partial<typeof startedRunsState> | null)?.isFromStart === true;
