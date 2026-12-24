import * as React from "react";

/**
 * A ref for a form that replaces a spinner: it focuses the field that
 * `selector` finds. The modal sets its own initial focus only when it opens.
 */
export const useFocusOnMount = (selector: string) =>
  React.useCallback(
    (form: HTMLFormElement | null) =>
      form?.querySelector<HTMLElement>(selector)?.focus(),
    [selector]
  );
