jest.unmock("react-router-dom");

import * as React from "react";
import { act, render, renderHook, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";

import {
  PartialStartError,
  StartApplicationMigrationsRequest,
  StartApplicationMigrationsResponse,
} from "@app/agentic";
import { NotificationsContext } from "@app/components/NotificationsContext";
import { BreadcrumbEntry } from "@app/hooks/useBreadcrumbs";
import { createLocationProbe } from "@app/test-config/location-probe";

import { useStartMigrations } from "./use-start-migrations";

// The start mutation: the test plays the server's answer.
const mockMutation: {
  onSuccess?: (
    response: StartApplicationMigrationsResponse,
    request: StartApplicationMigrationsRequest
  ) => void;
  onError?: (error: unknown) => void;
} = {};
jest.mock("@app/queries/agentic", () => ({
  useStartApplicationMigrationsMutation: (
    onSuccess: typeof mockMutation.onSuccess,
    onError: typeof mockMutation.onError
  ) => {
    mockMutation.onSuccess = onSuccess;
    mockMutation.onError = onError;
    return { mutate: jest.fn(), isPending: false };
  },
}));

const request: StartApplicationMigrationsRequest = {
  applicationIds: [1, 2, 3],
  planSelection: "recommended",
  targetBranch: "konveyor/agentic-migration",
};

const start = (linkCrumbs: BreadcrumbEntry[] = []) => {
  const probe = createLocationProbe();
  const pushNotification = jest.fn();
  const onStarted = jest.fn();
  renderHook(() => useStartMigrations(linkCrumbs, onStarted), {
    wrapper: ({ children }: { children: React.ReactNode }) => (
      <MemoryRouter initialEntries={["/applications"]}>
        <NotificationsContext.Provider
          value={{
            pushNotification,
            dismissNotification: jest.fn(),
            notifications: [],
          }}
        >
          {children}
        </NotificationsContext.Provider>
        <probe.LocationProbe />
      </MemoryRouter>
    ),
  });
  return { probe, pushNotification, onStarted };
};

describe("useStartMigrations", () => {
  it("opens the plan run when one was created", () => {
    const { probe, pushNotification, onStarted } = start();
    act(() =>
      mockMutation.onSuccess?.(
        { planRuns: [{ id: "7", name: "Run #7" }] },
        request
      )
    );
    expect(onStarted).toHaveBeenCalledTimes(1);
    expect(probe.location().pathname).toBe("/plan-runs/7");
    expect(pushNotification).not.toHaveBeenCalled();
  });

  it("stays and links to the plan runs when several were created", () => {
    const { probe, pushNotification } = start();
    act(() =>
      mockMutation.onSuccess?.(
        {
          planRuns: [
            { id: "7", name: "Run #7" },
            { id: "8", name: "Run #8" },
          ],
        },
        request
      )
    );
    expect(probe.location().pathname).toBe("/applications");
    expect(pushNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "agentic.execution.planRunsStarted",
        variant: "success",
      })
    );
    const { message } = pushNotification.mock.calls[0][0];
    expect(message.props.children).toBe("agentic.execution.viewPlanRuns");
  });

  it("opens the plan runs with the page's trail from the toast", async () => {
    // The inventory's trail: the plan runs list shows it as
    // "Application inventory > Plan runs" (plan-runs.test.tsx).
    const crumbs = [{ title: "Application inventory", path: "/applications" }];
    const { pushNotification } = start(crumbs);
    act(() =>
      mockMutation.onSuccess?.(
        {
          planRuns: [
            { id: "7", name: "Run #7" },
            { id: "8", name: "Run #8" },
          ],
        },
        request
      )
    );
    const { message } = pushNotification.mock.calls[0][0];
    const toastProbe = createLocationProbe();
    render(
      <MemoryRouter initialEntries={["/applications"]}>
        {message}
        <toastProbe.LocationProbe />
      </MemoryRouter>
    );
    await userEvent.click(
      screen.getByRole("link", { name: "agentic.execution.viewPlanRuns" })
    );
    expect(toastProbe.location().pathname).toBe("/plan-runs");
    expect(toastProbe.location().state).toEqual({ breadcrumbs: crumbs });
  });

  it("stays and says so when none was created", () => {
    const { probe, pushNotification } = start();
    act(() => mockMutation.onSuccess?.({ planRuns: [] }, request));
    expect(probe.location().pathname).toBe("/applications");
    expect(pushNotification).toHaveBeenCalledWith({
      title: "agentic.execution.noPlanRunStarted",
      variant: "danger",
    });
  });

  it("stays, says which applications did not start and links the plan run", async () => {
    const crumbs = [{ title: "Application inventory", path: "/applications" }];
    const { probe, pushNotification, onStarted } = start(crumbs);
    act(() =>
      mockMutation.onError?.(
        new PartialStartError(
          [{ planRunId: "7", planId: "to-quarkus", applicationIds: [1, 3] }],
          [{ applicationId: 2, reason: "quota exceeded" }],
          "Started on Inventory, Orders. Not started: Billing (quota exceeded)."
        )
      )
    );
    expect(probe.location().pathname).toBe("/applications");
    expect(onStarted).not.toHaveBeenCalled();
    expect(pushNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        title:
          "Started on Inventory, Orders. Not started: Billing (quota exceeded).",
        variant: "warning",
      })
    );
    const { message } = pushNotification.mock.calls[0][0];
    const toastProbe = createLocationProbe();
    render(
      <MemoryRouter initialEntries={["/applications"]}>
        {message}
        <toastProbe.LocationProbe />
      </MemoryRouter>
    );
    await userEvent.click(
      screen.getByRole("link", { name: "agentic.execution.viewPlanRun" })
    );
    expect(toastProbe.location().pathname).toBe("/plan-runs/7");
    expect(toastProbe.location().state).toEqual({ breadcrumbs: crumbs });
  });
});
