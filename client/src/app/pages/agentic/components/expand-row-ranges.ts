/**
 * PatternFly names an expand toggle after the id `simple-node{rowIndex}`.
 * Tables that can share a page, such as a wizard over the plan page, need
 * different row indexes to keep those ids unique.
 */
export const EXPAND_ROW_RANGE_SIZE = 100;

export const expandRowRanges = {
  planStages: 0,
  planSkills: 100,
  /** The plan wizard opens over the plan page. */
  wizardReviewStages: 200,
  wizardSkills: 300,
  /**
   * The Run migration plan wizard also opens over the plan page, but never
   * with the plan wizard.
   */
  runDialogReview: 200,
  /**
   * Each further plan's table starts one range above the last, so this stays
   * the highest range.
   */
  runDialogSkills: 400,
  planRunSkills: 0,
  stageRunSkills: 100,
} as const;
