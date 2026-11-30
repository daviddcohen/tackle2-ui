import * as React from "react";

/** A retry shows its progress at least this long, even when it fails fast. */
export const MIN_RETRY_PROGRESS_MS = 500;

type RetryStatus = "idle" | "pending" | "failed" | "succeeded";

export interface RetryWithProgress {
  /** Starts a retry; a retry already running is forgotten. */
  retry: () => void;
  /** A retry runs, or its progress is still within `minimumMs`. */
  isPending: boolean;
  /** The last retry failed. */
  hasFailed: boolean;
  /**
   * The last retry succeeded: the caller moves focus to the result, then
   * calls `reset`.
   */
  didSucceed: boolean;
  /** Forgets the last retry's outcome. */
  reset: () => void;
}

/**
 * A retry that keeps its progress up at least `minimumMs`, so a fast
 * failure still shows that the retry ran, and reports how it ended. The
 * caller keeps its error alert (and the focused "Try again") in place while
 * `isPending`: the query clears its error while it refetches, so the alert
 * cannot follow the query. A retry that settles after the component
 * unmounted, or after a later retry started, changes nothing.
 */
export const useRetryWithProgress = (
  refetch: () => Promise<{ isError: boolean }>,
  { minimumMs = MIN_RETRY_PROGRESS_MS }: { minimumMs?: number } = {}
): RetryWithProgress => {
  const [status, setStatus] = React.useState<RetryStatus>("idle");
  // The running retry: a settled retry that is no longer current is ignored.
  const currentRef = React.useRef<symbol>();
  const timerRef = React.useRef<ReturnType<typeof setTimeout>>();
  React.useEffect(
    () => () => {
      currentRef.current = undefined;
      clearTimeout(timerRef.current);
    },
    []
  );

  const retry = React.useCallback(() => {
    const run = Symbol("retry");
    currentRef.current = run;
    clearTimeout(timerRef.current);
    setStatus("pending");
    const minimum = new Promise<void>((resolve) => {
      timerRef.current = setTimeout(resolve, minimumMs);
    });
    const outcome = refetch().then(
      (result) => result.isError,
      () => true
    );
    void Promise.all([outcome, minimum]).then(([isError]) => {
      if (currentRef.current !== run) return;
      currentRef.current = undefined;
      setStatus(isError ? "failed" : "succeeded");
    });
  }, [refetch, minimumMs]);
  const reset = React.useCallback(() => setStatus("idle"), []);

  return {
    retry,
    isPending: status === "pending",
    hasFailed: status === "failed",
    didSucceed: status === "succeeded",
    reset,
  };
};
