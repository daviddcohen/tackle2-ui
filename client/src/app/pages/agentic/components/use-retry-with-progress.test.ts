import { act, renderHook } from "@app/test-config/test-utils";

import {
  MIN_RETRY_PROGRESS_MS,
  useRetryWithProgress,
} from "./use-retry-with-progress";

describe("useRetryWithProgress", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it("stays pending until the minimum time passes, even when the refetch fails fast", async () => {
    let settle: (result: { isError: boolean }) => void = () => undefined;
    const refetch = jest.fn(
      () =>
        new Promise<{ isError: boolean }>((resolve) => {
          settle = resolve;
        })
    );
    const { result } = renderHook(() => useRetryWithProgress(refetch));

    act(() => result.current.retry());
    expect(result.current.isPending).toBe(true);
    expect(refetch).toHaveBeenCalledTimes(1);

    await act(async () => settle({ isError: true }));
    expect(result.current.isPending).toBe(true);

    await act(async () => {
      jest.advanceTimersByTime(MIN_RETRY_PROGRESS_MS);
    });
    expect(result.current.isPending).toBe(false);
    expect(result.current.hasFailed).toBe(true);
    expect(result.current.didSucceed).toBe(false);
  });
});
