import * as React from "react";
import userEvent from "@testing-library/user-event";
import { AxiosError, AxiosHeaders } from "axios";

import { render, screen } from "@app/test-config/test-utils";

import { AgenticFetchAlert, AgenticFetchError } from "../agentic-fetch-error";

/** An axios error as the API client raises it: `status` with `data`, or no answer. */
const hubError = (status?: number, data?: unknown) =>
  new AxiosError(
    status == null
      ? "Network Error"
      : `Request failed with status code ${status}`,
    status == null ? AxiosError.ERR_NETWORK : AxiosError.ERR_BAD_RESPONSE,
    undefined,
    undefined,
    status == null
      ? undefined
      : {
          status,
          statusText: "",
          data,
          headers: {},
          config: { headers: new AxiosHeaders() },
        }
  );

const RBAC_MESSAGE =
  'agents.konveyor.io is forbidden: User "system:serviceaccount:konveyor-tackle:tackle-hub" cannot list resource "agents" in API group "konveyor.io" in the namespace "konveyor-tackle"';

describe("AgenticFetchError", () => {
  it("says the Hub could not be reached when nothing answered", () => {
    render(<AgenticFetchError error={hubError()} />);
    expect(screen.getByText("message.unableToConnect")).toBeInTheDocument();
    expect(
      screen.getByText("agentic.fetchError.unreachable")
    ).toBeInTheDocument();
  });

  it("keeps Unable to connect for a 503 and shows what the server said", () => {
    render(
      <AgenticFetchError
        error={hubError(503, { error: "The Hub is not available." })}
      />
    );
    expect(screen.getByText("message.unableToConnect")).toBeInTheDocument();
    expect(
      screen.getByText("agentic.fetchError.serverResponseStatus")
    ).toBeInTheDocument();
    expect(screen.getByText("The Hub is not available.")).toBeInTheDocument();
  });

  it("shows a Hub error answer with its message instead of the connection text", () => {
    render(
      <AgenticFetchError
        error={hubError(500, { error: "etcdserver: request timed out" })}
      />
    );
    expect(screen.getByText("agentic.fetchError.title")).toBeInTheDocument();
    expect(
      screen.getByText("etcdserver: request timed out")
    ).toBeInTheDocument();
    expect(screen.queryByText("message.unableToConnect")).toBeNull();
    expect(screen.queryByText("agentic.fetchError.unreachable")).toBeNull();
  });

  it("shows a missing scope as the Hub states it", () => {
    render(
      <AgenticFetchError
        error={hubError(403, {
          error: "Required scope not granted: agentic.agents:get",
        })}
      />
    );
    expect(screen.getByText("agentic.fetchError.title")).toBeInTheDocument();
    expect(
      screen.getByText("Required scope not granted: agentic.agents:get")
    ).toBeInTheDocument();
  });

  it("names the RBAC fix when the Hub's ServiceAccount is denied", () => {
    render(
      <AgenticFetchError error={hubError(500, { error: RBAC_MESSAGE })} />
    );
    expect(
      screen.getByText("agentic.fetchError.rbacTitle")
    ).toBeInTheDocument();
    expect(screen.getByText("agentic.fetchError.rbacHint")).toBeInTheDocument();
    expect(screen.getByText(RBAC_MESSAGE)).toBeInTheDocument();
  });

  it("keeps the status of an answer with no message, and drops an HTML page", () => {
    render(
      <AgenticFetchError error={hubError(500, "<html>Bad gateway</html>")} />
    );
    expect(
      screen.getByText("Request failed with status code 500")
    ).toBeInTheDocument();
    expect(screen.queryByText(/Bad gateway/)).toBeNull();
  });

  it("offers Try again only with onRetry, and calls it", async () => {
    const user = userEvent.setup();
    const onRetry = jest.fn();
    const { rerender } = render(
      <AgenticFetchError error={hubError(500, { error: "boom" })} />
    );
    expect(
      screen.queryByRole("button", { name: "agentic.fetchError.tryAgain" })
    ).toBeNull();
    rerender(
      <AgenticFetchError
        error={hubError(500, { error: "boom" })}
        onRetry={onRetry}
      />
    );
    await user.click(
      screen.getByRole("button", { name: "agentic.fetchError.tryAgain" })
    );
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});

describe("AgenticFetchAlert", () => {
  it("is a warning with its title, the Hub's answer and Try again", async () => {
    const user = userEvent.setup();
    const onRetry = jest.fn();
    render(
      <AgenticFetchAlert
        title="Migration status could not be loaded"
        error={hubError(500, { error: "etcdserver: leader changed" })}
        onRetry={onRetry}
      />
    );
    expect(
      screen.getByRole("heading", {
        name: /Migration status could not be loaded/,
      })
    ).toBeInTheDocument();
    expect(screen.getByText("etcdserver: leader changed")).toBeInTheDocument();
    await user.click(
      screen.getByRole("button", { name: "agentic.fetchError.tryAgain" })
    );
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
