import { QueryClient } from "@tanstack/react-query";
import { AxiosError, AxiosResponse } from "axios";

import { renderHook } from "@app/test-config/test-utils";

import { agenticRetry, useRetryUnlessNotFound } from "./retry";

const failed = (status: number) =>
  new AxiosError("failed", undefined, undefined, undefined, {
    status,
  } as AxiosResponse);

describe("Retries", () => {
  it("never ask again for what is not found", () => {
    const { result } = renderHook(() => useRetryUnlessNotFound(), {
      queryClient: new QueryClient(),
    });
    expect(result.current(0, failed(404))).toBe(false);
    // React Query's default for the rest: three times.
    expect(result.current(2, failed(503))).toBe(true);
    expect(result.current(3, failed(503))).toBe(false);
  });

  it("ask the agentic API once more, unless it refused", () => {
    expect(agenticRetry(0, failed(503))).toBe(true);
    expect(agenticRetry(1, failed(503))).toBe(false);
    expect(agenticRetry(0, failed(403))).toBe(false);
  });
});
