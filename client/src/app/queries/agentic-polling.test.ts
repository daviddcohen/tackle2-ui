import { AxiosError, AxiosHeaders } from "axios";

import { isClientError, pollThroughTransientErrors } from "./agentic-polling";

const axiosError = (status?: number) =>
  new AxiosError(
    "failed",
    status == null ? AxiosError.ERR_NETWORK : String(status),
    undefined,
    undefined,
    status == null
      ? undefined
      : {
          status,
          statusText: "",
          data: {},
          headers: {},
          config: { headers: new AxiosHeaders() },
        }
  );

const query = (
  status: "loading" | "error" | "success",
  { data, error }: { data?: unknown; error?: unknown } = {}
) => ({ state: { status, data, error } });

describe("isClientError", () => {
  it("is true for a 4xx answer only", () => {
    expect(isClientError(axiosError(400))).toBe(true);
    expect(isClientError(axiosError(404))).toBe(true);
    expect(isClientError(axiosError(500))).toBe(false);
    expect(isClientError(axiosError(503))).toBe(false);
    expect(isClientError(axiosError())).toBe(false);
    expect(isClientError(new Error("failed"))).toBe(false);
  });

  it("is false for a timeout or a rate limit, which pass", () => {
    expect(isClientError(axiosError(408))).toBe(false);
    expect(isClientError(axiosError(429))).toBe(false);
  });
});

describe("pollThroughTransientErrors", () => {
  it("polls a query that loads or has loaded", () => {
    expect(pollThroughTransientErrors(query("loading"), 5000)).toBe(5000);
    expect(
      pollThroughTransientErrors(query("success", { data: [] }), 5000)
    ).toBe(5000);
    expect(
      pollThroughTransientErrors(query("success", { data: [] }), false)
    ).toBe(false);
  });

  it("stops a query that never loaded once it fails", () => {
    expect(
      pollThroughTransientErrors(
        query("error", { error: axiosError(503) }),
        5000
      )
    ).toBe(false);
  });

  it("keeps polling a query with data through a 5xx or a network error", () => {
    expect(
      pollThroughTransientErrors(
        query("error", { data: [], error: axiosError(503) }),
        5000
      )
    ).toBe(5000);
    expect(
      pollThroughTransientErrors(
        query("error", { data: { id: 1 }, error: axiosError() }),
        3000
      )
    ).toBe(3000);
  });

  it("keeps polling a query with data through a rate limit", () => {
    expect(
      pollThroughTransientErrors(
        query("error", { data: [], error: axiosError(429) }),
        5000
      )
    ).toBe(5000);
  });

  it("stops a query with data after a 4xx", () => {
    expect(
      pollThroughTransientErrors(
        query("error", { data: [], error: axiosError(403) }),
        5000
      )
    ).toBe(false);
    expect(
      pollThroughTransientErrors(
        query("error", { data: [], error: axiosError(404) }),
        5000
      )
    ).toBe(false);
  });
});
