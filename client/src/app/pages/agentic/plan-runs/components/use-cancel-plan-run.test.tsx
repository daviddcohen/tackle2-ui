import userEvent from "@testing-library/user-event";

import { PlanRun } from "@app/agentic";
import { NotificationsContext } from "@app/components/NotificationsContext";
import {
  agenticError,
  recordAgenticWrites,
} from "@app/test-config/agentic-stubs";
import {
  createMockNotifications,
  render,
  screen,
  waitFor,
  within,
} from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import { useCancelPlanRun } from "./use-cancel-plan-run";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);

jest.mock("@app/auth", () => ({
  ...jest.requireActual("@app/auth"),
  useHasSomeScopes: () => true,
}));

const runOf = (status: PlanRun["status"]): PlanRun => ({
  name: "java-ee-to-quarkus-x7k2p",
  plan: { id: "1", name: "Java EE to Quarkus" },
  application: { id: 1, name: "Customer Management" },
  status,
  targetBranch: "konveyor/agentic-migration",
  createdAt: "2026-11-10T10:05:00Z",
  stageRuns: [],
});

/** The run page header's action as a button, and the hook's dialog. */
const Header = ({ planRun }: { planRun: PlanRun }) => {
  const { action, modal } = useCancelPlanRun(planRun);
  return (
    <>
      {action != null ? (
        <button type="button" onClick={action.onClick}>
          {action.label}
        </button>
      ) : null}
      {modal}
    </>
  );
};

describe("useCancelPlanRun", () => {
  it("closes its confirmation when the run ends meanwhile, and sends no cancel", async () => {
    const user = userEvent.setup();
    const writes = recordAgenticWrites(server, "planRuns", {
      cancel: () => undefined,
    });
    const { rerender } = render(<Header planRun={runOf("Running")} />);
    await user.click(screen.getByRole("button", { name: "Cancel run" }));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();

    // A poll reads the run as ended while the dialog is open.
    rerender(<Header planRun={runOf("Succeeded")} />);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.queryByRole("button", { name: "Cancel run" })).toBeNull();
    expect(writes.cancel).toEqual([]);
  });

  it("says that the run was not canceled, with the server's message", async () => {
    const user = userEvent.setup();
    recordAgenticWrites(server, "planRuns", {
      cancel: () => agenticError(500, "store unavailable"),
    });
    const notifications = createMockNotifications();
    render(
      <NotificationsContext.Provider value={notifications}>
        <Header planRun={runOf("Running")} />
      </NotificationsContext.Provider>
    );
    await user.click(screen.getByRole("button", { name: "Cancel run" }));
    await user.click(
      within(await screen.findByRole("dialog")).getByRole("button", {
        name: "Cancel run",
      })
    );
    await waitFor(() =>
      expect(notifications.pushNotification).toHaveBeenCalledWith({
        title: "No plan run was canceled",
        message: "store unavailable",
        variant: "danger",
      })
    );
  });
});
