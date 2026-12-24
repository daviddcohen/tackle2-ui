/** The dialog's focus trap, around the modal box: where its menus open. */
export const RUN_DIALOG_ID = "run-migration-plan-dialog";

/** Step 1, where a start that leaves applications out goes back to. */
export const APPLICATIONS_STEP_ID = "run-migration-plan-step-applications";

/** The applications table's bulk selector toggle, for focus. */
export const BULK_TOGGLE_ID = "run-migration-plan-bulk-toggle";

/** A footer's line that says what Next or Run waits on. */
export const NEXT_WAITS_ID = "run-migration-plan-next-waits";

/**
 * Where the dialog's menus open: in its focus trap, as in PatternFly's "Modal
 * with dropdown". On `document.body`, the default, a mouse pick is a click
 * outside the dialog, and the focus trap stops for good.
 */
export const inRunDialog = () =>
  document.getElementById(RUN_DIALOG_ID) ?? document.body;

/**
 * Shorter in a low window, because the part of a menu below the window cannot
 * be scrolled to.
 */
export const MENU_HEIGHT = "min(20rem, 36vh)";
