jest.unmock("react-router-dom");
// English copy, to read the names the toasts give.
jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);

import * as React from "react";
import {
  act,
  render,
  renderHook,
  screen,
  within,
} from "@testing-library/react";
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
  targetBranch: "konveyor/migration-1764400000",
};

const applications = [
  { id: 1, name: "Customer Management" },
  { id: 2, name: "Branch Operations" },
  { id: 3, name: "Inventory Service" },
];

/** Renders a toast's message in a router, to follow its link. */
const renderMessage = (message: React.ReactNode) => {
  const probe = createLocationProbe();
  render(
    <MemoryRouter initialEntries={["/applications"]}>
      {message}
      <probe.LocationProbe />
    </MemoryRouter>
  );
  return probe;
};

const start = (linkCrumbs: BreadcrumbEntry[] = []) => {
  const probe = createLocationProbe();
  const pushNotification = jest.fn();
  const onStarted = jest.fn();
  renderHook(() => useStartMigrations(linkCrumbs, onStarted, applications), {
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
        title: "2 plan runs started",
        variant: "success",
      })
    );
    renderMessage(pushNotification.mock.calls[0][0].message);
    expect(
      screen.getByRole("link", { name: "View plan runs" })
    ).toBeInTheDocument();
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
    const toastProbe = renderMessage(pushNotification.mock.calls[0][0].message);
    await userEvent.click(screen.getByRole("link", { name: "View plan runs" }));
    expect(toastProbe.location().pathname).toBe("/plan-runs");
    expect(toastProbe.location().state).toEqual({ breadcrumbs: crumbs });
  });

  it("stays and says so when none was created", () => {
    const { probe, pushNotification } = start();
    act(() => mockMutation.onSuccess?.({ planRuns: [] }, request));
    expect(probe.location().pathname).toBe("/applications");
    expect(pushNotification).toHaveBeenCalledWith({
      title: "No plan run was started",
      variant: "danger",
    });
  });

  it("names each application a partial start refused, and what it started", async () => {
    const crumbs = [{ title: "Application inventory", path: "/applications" }];
    const { probe, pushNotification, onStarted } = start(crumbs);
    act(() =>
      mockMutation.onError?.(
        new PartialStartError(
          [{ planRunId: "7", planId: "1", applicationIds: [1] }],
          [
            { applicationId: 2, reason: "It has no source repository." },
            { applicationId: 3, reason: "A plan run on it has not ended." },
          ],
          "Started on Customer Management. Not started: ..."
        )
      )
    );
    // The dialog stays: nothing reports it started.
    expect(onStarted).not.toHaveBeenCalled();
    expect(probe.location().pathname).toBe("/applications");
    const toast = pushNotification.mock.calls[0][0];
    expect(toast).toMatchObject({
      title: "2 applications were not started",
      variant: "danger",
    });
    const toastProbe = renderMessage(toast.message);
    expect(
      screen.getByText("Branch Operations: It has no source repository.")
    ).toBeInTheDocument();
    expect(
      screen.getByText("Inventory Service: A plan run on it has not ended.")
    ).toBeInTheDocument();
    // Its own wording, not the error's.
    expect(screen.queryByText(/Not started:/)).not.toBeInTheDocument();
    const started = screen.getByText(/Customer Management started\./);
    await userEvent.click(
      within(started).getByRole("link", { name: "View plan run" })
    );
    expect(toastProbe.location().pathname).toBe("/plan-runs/7");
    // With the page's trail, as the plan run it opens on a full start.
    expect(toastProbe.location().state).toEqual({ breadcrumbs: crumbs });
  });

  it("names the applications of each plan run a partial start created", () => {
    const { pushNotification } = start();
    act(() =>
      mockMutation.onError?.(
        new PartialStartError(
          [
            { planRunId: "7", planId: "1", applicationIds: [1, 2] },
            { planRunId: "8", planId: "2", applicationIds: [9] },
          ],
          [{ applicationId: 3, reason: "It has no source repository." }],
          "Started on ..."
        )
      )
    );
    expect(pushNotification.mock.calls[0][0].title).toBe(
      "1 application was not started"
    );
    renderMessage(pushNotification.mock.calls[0][0].message);
    const links = (text: RegExp) =>
      within(screen.getByText(text))
        .getAllByRole("link")
        .map((link) => link.getAttribute("href"));
    expect(
      links(/Customer Management and Branch Operations started\./)
    ).toEqual(["/plan-runs/7"]);
    // An application the dialog did not list goes by its id.
    expect(links(/#9 started\./)).toEqual(["/plan-runs/8"]);
  });

  it("says why when the start failed before any run", () => {
    const { pushNotification, onStarted } = start();
    act(() =>
      mockMutation.onError?.(
        new Error("Billing has several target profiles. Pick one.")
      )
    );
    expect(onStarted).not.toHaveBeenCalled();
    expect(pushNotification).toHaveBeenCalledWith({
      title: "Billing has several target profiles. Pick one.",
      variant: "danger",
    });
  });
});
