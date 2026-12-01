import userEvent from "@testing-library/user-event";
import { AxiosError, AxiosHeaders } from "axios";
import { MemoryRouter } from "react-router-dom";

import { PlanRun } from "@app/agentic";
import { render, screen } from "@app/test-config/test-utils";

import { PlanRunsTab, PlanRunsTabProps } from "./plan-runs-tab";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);
// setupTests stubs useLocation; the table's URL state needs the real one.
jest.mock("react-router-dom", () => jest.requireActual("react-router-dom"));

/** The API client's error for a Hub answer of `status` with `data`. */
const hubError = (status: number, data: unknown) =>
  new AxiosError(
    `Request failed with status code ${status}`,
    AxiosError.ERR_BAD_RESPONSE,
    undefined,
    undefined,
    {
      status,
      statusText: "",
      data,
      headers: {},
      config: { headers: new AxiosHeaders() },
    }
  );

const planRun: PlanRun = {
  id: "1",
  name: "Run #1: Java EE to Quarkus",
  planId: "1",
  planName: "Java EE to Quarkus",
  applications: [{ id: 1, name: "Customer Management" }],
  status: "Running",
  targetBranch: "konveyor/agentic-migration",
  startedAt: "2026-11-10T10:06:00Z",
  stageRuns: [],
};

const renderTab = (props: Partial<PlanRunsTabProps>) =>
  render(
    <MemoryRouter>
      <PlanRunsTab
        planRuns={[planRun]}
        isLoading={false}
        fetchError={undefined}
        onRetry={jest.fn()}
        planChildCrumbs={[]}
        {...props}
      />
    </MemoryRouter>
  );

describe("PlanRunsTab", () => {
  it("keeps the plan's runs through a failed refresh, under an alert with Try again", async () => {
    const onRetry = jest.fn();
    renderTab({
      fetchError: hubError(503, { error: "The Hub is restarting." }),
      onRetry,
    });
    expect(
      screen.getByRole("heading", {
        name: /The information shown could not be refreshed/,
      })
    ).toBeInTheDocument();
    expect(screen.getByText("The Hub is restarting.")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Run #1: Java EE to Quarkus" })
    ).toBeInTheDocument();
    expect(screen.queryByText("Unable to load data")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("shows the error row when no runs were ever read", () => {
    renderTab({
      planRuns: [],
      fetchError: hubError(500, { error: "etcdserver: leader changed" }),
    });
    expect(screen.getByText("Unable to load data")).toBeInTheDocument();
    expect(screen.getByText("etcdserver: leader changed")).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", {
        name: /The information shown could not be refreshed/,
      })
    ).toBeNull();
  });
});
