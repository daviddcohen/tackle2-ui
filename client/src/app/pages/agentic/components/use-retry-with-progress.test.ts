import { act, renderHook } from "@app/test-config/test-utils";

import {
  MIN_RETRY_PROGRESS_MS,
  useRetryWithProgress,
} from "./use-retry-with-progress";

/** A refetch the test settles by hand. */
const deferredRefetch = () => {
  let settle: (result: { isError: boolean }) => void = () => undefined;
  let fail: () => void = () => undefined;
  const refetch = jest.fn(
    () =>
      new Promise<{ isError: boolean }>((resolve, reject) => {
        settle = resolve;
        fail = () => reject(new Error("network"));
      })
  );
  return {
    refetch,
    settle: (result: { isError: boolean }) => settle(result),
    fail: () => fail(),
  };
};

describe("useRetryWithProgress", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it("stays pending until the minimum time passes, even when the refetch fails fast", async () => {
    const { refetch, settle } = deferredRefetch();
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

  it("waits for a slow refetch after the minimum time, then reports success", async () => {
    const { refetch, settle } = deferredRefetch();
    const { result } = renderHook(() => useRetryWithProgress(refetch));

    act(() => result.current.retry());
    await act(async () => {
      jest.advanceTimersByTime(MIN_RETRY_PROGRESS_MS * 4);
    });
    expect(result.current.isPending).toBe(true);

    await act(async () => settle({ isError: false }));
    expect(result.current.isPending).toBe(false);
    expect(result.current.didSucceed).toBe(true);
    expect(result.current.hasFailed).toBe(false);

    act(() => result.current.reset());
    expect(result.current.didSucceed).toBe(false);
  });

  it("counts a rejected refetch as a failure", async () => {
    const { refetch, fail } = deferredRefetch();
    const { result } = renderHook(() =>
      useRetryWithProgress(refetch, { minimumMs: 0 })
    );

    act(() => result.current.retry());
    await act(async () => {
      fail();
      jest.advanceTimersByTime(0);
    });
    expect(result.current.hasFailed).toBe(true);
  });

  it("ignores a retry that a later retry replaced", async () => {
    const first = deferredRefetch();
    const second = deferredRefetch();
    const refetch = jest
      .fn()
      .mockImplementationOnce(first.refetch)
      .mockImplementationOnce(second.refetch);
    const { result } = renderHook(() =>
      useRetryWithProgress(refetch, { minimumMs: 0 })
    );

    act(() => result.current.retry());
    act(() => result.current.retry());
    await act(async () => {
      first.settle({ isError: false });
      jest.advanceTimersByTime(0);
    });
    expect(result.current.isPending).toBe(true);

    await act(async () => {
      second.settle({ isError: true });
      jest.advanceTimersByTime(0);
    });
    expect(result.current.hasFailed).toBe(true);
  });

  it("changes nothing when the retry settles after unmount", async () => {
    const { refetch, settle } = deferredRefetch();
    const { result, unmount } = renderHook(() => useRetryWithProgress(refetch));

    act(() => result.current.retry());
    unmount();
    await act(async () => {
      settle({ isError: false });
      jest.advanceTimersByTime(MIN_RETRY_PROGRESS_MS);
    });

    // The last render is the pending one: nothing updated after unmount.
    expect(result.current.isPending).toBe(true);
  });
});
