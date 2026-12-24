import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw/http";

import { PlanRun } from "@app/agentic";
import { render, screen, waitFor } from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import { planRunRows } from "./plan-run-rows";
import { PlanRunsBulkActions } from "./plan-runs-bulk-actions";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);

describe("PlanRunsBulkActions Run again", () => {
  const endedRun = (
    name: string,
    application: PlanRun["application"]
  ): PlanRun => ({
    name,
    plan: { id: "to-quarkus", name: "To Quarkus" },
    application,
    status: "Succeeded",
    createdAt: "2026-12-08T10:05:00Z",
    stageRuns: [],
  });
  const ofOrders = endedRun("quarkus-1", { id: 1, name: "Orders" });
  /** Its application was deleted: the Hub lists only Orders and Billing. */
  const ofDeleted = endedRun("quarkus-2", { id: 2, name: "#2" });
  const ofNone = endedRun("quarkus-3", undefined);

  const stillRunning: PlanRun = {
    ...endedRun("quarkus-4", { id: 4, name: "Billing" }),
    status: "Running",
  };

  const openMenu = async (runs: PlanRun[]) => {
    let isAnswered = false;
    server.use(
      http.get("/hub/applications", () => {
        isAnswered = true;
        return HttpResponse.json([
          { id: 1, name: "Orders" },
          { id: 4, name: "Billing" },
        ]);
      })
    );
    const openRunMigrationPlan = jest.fn();
    render(
      <PlanRunsBulkActions
        selected={planRunRows(runs)}
        canDecide={false}
        canCancel={false}
        canDelete
        openRunMigrationPlan={openRunMigrationPlan}
      />
    );
    await waitFor(() => expect(isAnswered).toBe(true));
    await userEvent.click(
      screen.getByRole("button", { name: "Plan run actions" })
    );
    return openRunMigrationPlan;
  };
  const runAgain = () => screen.getByRole("menuitem", { name: "Run again" });

  it("runs again only the ended runs whose application still exists", async () => {
    const openRunMigrationPlan = await openMenu([
      ofDeleted,
      ofNone,
      stillRunning,
      ofOrders,
    ]);
    await userEvent.click(runAgain());
    expect(openRunMigrationPlan).toHaveBeenCalledTimes(1);
    const [applications, options] = openRunMigrationPlan.mock.calls[0];
    expect(applications).toEqual([{ id: 1, name: "Orders" }]);
    expect([...options.rerun.keys()]).toEqual([1]);
  });

  it("is off, with why on hover, when no selected run has an application that exists", async () => {
    const openRunMigrationPlan = await openMenu([ofDeleted, ofNone]);
    await waitFor(() =>
      expect(runAgain()).toHaveAttribute("aria-disabled", "true")
    );
    await userEvent.hover(runAgain());
    expect(
      await screen.findByText("Application not found")
    ).toBeInTheDocument();
    await userEvent.click(runAgain());
    expect(openRunMigrationPlan).not.toHaveBeenCalled();
  });
});
