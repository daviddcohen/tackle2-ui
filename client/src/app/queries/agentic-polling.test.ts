import { AxiosError, AxiosResponse } from "axios";

import { pollThroughTransientErrors } from "./agentic-polling";

const failed = (status?: number) =>
  new AxiosError(
    "failed",
    undefined,
    undefined,
    undefined,
    status == null ? undefined : ({ status } as AxiosResponse)
  );

const afterError = (error: AxiosError, data?: unknown) =>
  pollThroughTransientErrors({ state: { status: "error", data, error } }, 5000);

describe("pollThroughTransientErrors", () => {
  it("asks on for a page that has data, unless the Hub refuses it", () => {
    expect(afterError(failed(), [])).toBe(5000);
    expect(afterError(failed(503), [])).toBe(5000);
    expect(afterError(failed(429), [])).toBe(5000);
    expect(afterError(failed(403), [])).toBe(false);
  });

  it("stops when the first read fails, so its error stays on screen", () => {
    expect(afterError(failed(503))).toBe(false);
  });
});
