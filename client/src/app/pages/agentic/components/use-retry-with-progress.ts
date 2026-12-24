import * as React from "react";

/** A retry that fails fast still shows that it ran. */
export const MIN_RETRY_PROGRESS_MS = 500;

type RetryStatus = "idle" | "pending" | "failed" | "succeeded";

export interface RetryWithProgress {
  retry: () => void;
  isPending: boolean;
  hasFailed: boolean;
  /** The caller moves focus to the result, then calls `reset`. */
  didSucceed: boolean;
  reset: () => void;
}

/**
 * The query clears its error while it reads again, so the caller keeps its
 * alert while `isPending`.
 */
export const useRetryWithProgress = (
  refetch: () => Promise<{ isError: boolean }>
): RetryWithProgress => {
  const [status, setStatus] = React.useState<RetryStatus>("idle");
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
      timerRef.current = setTimeout(resolve, MIN_RETRY_PROGRESS_MS);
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
  }, [refetch]);
  const reset = React.useCallback(() => setStatus("idle"), []);

  return {
    retry,
    isPending: status === "pending",
    hasFailed: status === "failed",
    didSucceed: status === "succeeded",
    reset,
  };
};
