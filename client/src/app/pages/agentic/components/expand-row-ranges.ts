/**
 * The row index range of each expandable table (PF `Td expand`) in the
 * agentic pages.
 *
 * PF names an expand toggle with `aria-labelledby="simple-node{rowIndex}
 * {expandId}{rowIndex}"` and does not let the caller change it. The tables
 * put `id="simple-node{rowIndex}"` on the row's title, so each toggle is
 * named after its row ("Stage 1: Migrate Details"). Those ids must be
 * unique in the document, and the plan wizard and the Run migration plan
 * dialog open over the plan page, so every table that can share a page
 * with another starts its rows at its own offset here. A range holds
 * `EXPAND_ROW_RANGE_SIZE` rows.
 */
export const EXPAND_ROW_RANGE_SIZE = 100;

export const expandRowRanges = {
  /** Plan page: Stages. */
  planStages: 0,
  /** Plan page: Skills by stage. */
  planSkills: 100,
  /** Plan wizard, Review step: Stages (over the plan page). */
  wizardReviewStages: 200,
  /** Plan wizard, Skills step (over the plan page). */
  wizardSkills: 300,
  /**
   * Run migration plan dialog: the skills of its first plan group; group
   * `n` starts `n` ranges later (`runDialogSkillsOffset`).
   */
  runDialogSkills: 400,
  /** Plan run page: Skills by stage (the table's default offset). */
  planRunSkills: 0,
  /** Stage run page: the stage's skills (the Run dialog starts above it). */
  stageRunSkills: 100,
} as const;

/** The offset of the Run dialog's skills table for its plan group `index`. */
export const runDialogSkillsOffset = (index: number) =>
  expandRowRanges.runDialogSkills + index * EXPAND_ROW_RANGE_SIZE;
