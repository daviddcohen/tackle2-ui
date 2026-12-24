import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";

import { MigrationPlan } from "@app/agentic";
import { Archetype } from "@app/api/models";
import { NotificationsContext } from "@app/components/NotificationsContext";
import {
  agenticError,
  defaultReply,
  recordAgenticWrites,
} from "@app/test-config/agentic-stubs";
import {
  createMockNotifications,
  render,
  screen,
  waitFor,
} from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import { AssignMigrationPlanModal } from "../assign-migration-plan-modal";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);
jest.mock("react-router", () => jest.requireActual("react-router"));

const profile = { id: 11, name: "Quarkus 3.x", generators: [] };
const archetype: Archetype = {
  id: 1,
  name: "Java EE Application",
  description: "",
  comments: "",
  tags: [],
  criteria: [],
  profiles: [profile],
};
const plan = (id: string, name: string): MigrationPlan => ({
  id,
  name,
  description: "",
  stages: [],
  migrationPaths: [],
});
const toQuarkus = plan("1", "Java EE to Quarkus");
const replatform = plan("2", "Replatform");

const renderModal = ({
  assignedPlan,
  plans = [toQuarkus, replatform],
  isPlansError = false,
}: {
  assignedPlan?: MigrationPlan;
  plans?: MigrationPlan[];
  isPlansError?: boolean;
} = {}) => {
  const onClose = jest.fn();
  const notifications = createMockNotifications();
  const modalOf = (assigned?: MigrationPlan) => (
    <NotificationsContext.Provider value={notifications}>
      <MemoryRouter>
        <AssignMigrationPlanModal
          archetype={archetype}
          profile={profile}
          assignedPlan={assigned}
          plans={plans}
          isPlansError={isPlansError}
          onClose={onClose}
        />
      </MemoryRouter>
    </NotificationsContext.Provider>
  );
  const { rerender } = render(modalOf(assignedPlan));
  return {
    onClose,
    notifications,
    /** The page reads another plan for the profile. */
    showAssigned: (plan: MigrationPlan) => rerender(modalOf(plan)),
  };
};

const choose = (name: string) =>
  userEvent.selectOptions(
    screen.getByRole("combobox", { name: "Migration plan" }),
    name
  );
const save = () =>
  userEvent.click(screen.getByRole("button", { name: "Save" }));

describe("AssignMigrationPlanModal", () => {
  it("assigns the chosen plan, and stays open until it is saved", async () => {
    let answer = () => {};
    const isAnswered = new Promise<void>((resolve) => (answer = resolve));
    const writes = recordAgenticWrites(server, "plans", {
      assign: () => isAnswered,
    });
    const { onClose, notifications } = renderModal();
    expect(screen.getByRole("dialog")).toHaveAccessibleName(
      "Assign migration plan to Quarkus 3.x"
    );
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    await choose("Replatform");
    await save();
    await waitFor(() =>
      expect(writes.assign).toEqual([
        { archetypeId: 1, targetProfileId: 11, planId: "2" },
      ])
    );
    await userEvent.keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();
    answer();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(notifications.pushNotification).toHaveBeenCalledWith({
      title: "Migration plan for Quarkus 3.x updated",
      variant: "success",
    });
  });

  it("asks for a plan when the empty field is left", async () => {
    renderModal();
    await userEvent.click(screen.getByRole("combobox"));
    await userEvent.tab();
    expect(
      await screen.findByText("This field is required.")
    ).toBeInTheDocument();
  });

  it("removes the plan it opened with, not one assigned since", async () => {
    const writes = recordAgenticWrites(server, "plans", {
      unassign: defaultReply,
    });
    const { onClose, showAssigned } = renderModal({
      assignedPlan: toQuarkus,
    });
    showAssigned(replatform);
    await choose("No migration plan");
    await save();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(writes.unassign).toEqual([
      { archetypeId: 1, targetProfileId: 11, planId: "1" },
    ]);
  });

  it("keeps the choice when the save fails", async () => {
    recordAgenticWrites(server, "plans", { assign: () => agenticError(500) });
    const { onClose, notifications } = renderModal();
    await choose("Replatform");
    await save();
    await waitFor(() =>
      expect(notifications.pushNotification).toHaveBeenCalledWith(
        expect.objectContaining({ variant: "danger" })
      )
    );
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole("combobox")).toHaveDisplayValue("Replatform");
  });

  it("says when the plans could not be loaded", () => {
    renderModal({ plans: [], isPlansError: true });
    expect(
      screen.getByText("Migration plans could not be loaded")
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
  });

  it("links to the plans page when there are none", () => {
    renderModal({ plans: [] });
    expect(
      screen.getByRole("link", { name: "Go to migration plans" })
    ).toHaveAttribute("href", "/migration-plans");
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
  });
});
