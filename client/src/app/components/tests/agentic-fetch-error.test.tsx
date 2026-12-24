import userEvent from "@testing-library/user-event";
import { AxiosError, AxiosResponse } from "axios";

import { render, screen } from "@app/test-config/test-utils";

import { AgenticFetchAlert, AgenticFetchError } from "../agentic-fetch-error";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);

const answered = (status: number, data: unknown) =>
  new AxiosError(
    `Request failed with status code ${status}`,
    AxiosError.ERR_BAD_RESPONSE,
    undefined,
    undefined,
    { status, data } as AxiosResponse
  );

describe("AgenticFetchError", () => {
  it("says when the Hub cannot be reached", () => {
    render(<AgenticFetchError error={new AxiosError("Network Error")} />);
    expect(
      screen.getByRole("heading", { name: "Unable to connect" })
    ).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(
      /Check your connection/
    );
  });

  it("shows the Hub's own message, and reads again", async () => {
    const onRetry = jest.fn();
    render(
      <AgenticFetchError
        error={answered(500, { error: "etcdserver: request timed out" })}
        onRetry={onRetry}
      />
    );
    expect(
      screen.getByRole("heading", { name: "Unable to load data" })
    ).toBeInTheDocument();
    expect(screen.getByText("Server response (500):")).toBeInTheDocument();
    expect(
      screen.getByText("etcdserver: request timed out")
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalled();
  });

  it("names the fix when Kubernetes denies the Hub", () => {
    const denied =
      'agents.konveyor.io is forbidden: User "system:serviceaccount:konveyor-tackle:tackle-hub" cannot list resource "agents"';
    render(<AgenticFetchError error={answered(500, { error: denied })} />);
    expect(
      screen.getByRole("heading", {
        name: "The Hub cannot read agentic resources",
      })
    ).toBeInTheDocument();
    expect(screen.getByText(denied)).toBeInTheDocument();
  });

  it("shows the status instead of a proxy's HTML page", () => {
    render(
      <AgenticFetchError error={answered(500, "<html>Bad gateway</html>")} />
    );
    expect(
      screen.getByText("Request failed with status code 500")
    ).toBeInTheDocument();
    expect(screen.queryByText(/Bad gateway/)).toBeNull();
  });
});

describe("AgenticFetchAlert", () => {
  it("says what could not be read, with the Hub's message and Try again", async () => {
    const onRetry = jest.fn();
    render(
      <AgenticFetchAlert
        title="Migration status could not be loaded"
        error={answered(500, { error: "etcdserver: leader changed" })}
        onRetry={onRetry}
      />
    );
    expect(
      screen.getByRole("heading", {
        name: /Migration status could not be loaded/,
      })
    ).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "etcdserver: leader changed"
    );
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalled();
  });
});
