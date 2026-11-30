import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";

import { MigrationPlan } from "@app/agentic";
import { Archetype } from "@app/api/models";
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

import { AssignMigrationPlanModal } from "../assign-migration-plan-modal";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);
jest.mock("react-router-dom", () => jest.requireActual("react-router-dom"));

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

const javaEeToQuarkus = plan("1", "Java EE to Quarkus");
const liftAndShift = plan("2", "OpenShift lift and shift");

/**
 * Records the assign writes and answers each once `release` is called: with
 * no content, or with `failStatus` when given.
 */
const holdSaves = (failStatus?: number) => {
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  const writes = recordAgenticWrites(server, "plans", {
    assign: async () => {
      await gate;
      return failStatus === undefined ? undefined : agenticError(failStatus);
    },
  });
  return { saved: writes.assign, release: () => release() };
};

const renderModal = ({
  assignedPlan,
  plans = [javaEeToQuarkus, liftAndShift],
  isPlansError = false,
}: {
  assignedPlan?: MigrationPlan;
  plans?: MigrationPlan[];
  isPlansError?: boolean;
} = {}) => {
  const onClose = jest.fn();
  const notifications = createMockNotifications();
  render(
    <NotificationsContext.Provider value={notifications}>
      <MemoryRouter>
        <AssignMigrationPlanModal
          archetype={archetype}
          profile={profile}
          assignedPlan={assignedPlan}
          plans={plans}
          isPlansError={isPlansError}
          linkTo={(pathname) => ({ to: pathname })}
          onClose={onClose}
        />
      </MemoryRouter>
    </NotificationsContext.Provider>
  );
  return { dialog: screen.getByRole("dialog"), onClose, notifications };
};

/** Only Close in the footer, next to the header's close button. */
const expectOnlyClose = (dialog: HTMLElement) => {
  expect(
    within(dialog)
      .getAllByRole("button")
      .map((button) => button.textContent)
  ).toEqual(["", "Close"]);
  expect(screen.getByText("Close").closest("button")).toHaveClass(
    "pf-m-secondary"
  );
};

describe("AssignMigrationPlanModal", () => {
  it("names archetype and profile, focuses the plan and waits while it saves", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const writes = recordAgenticWrites(server, "plans", {
      assign: async () => {
        await gate;
      },
    });
    const onClose = jest.fn();
    const notifications = createMockNotifications();
    render(
      <NotificationsContext.Provider value={notifications}>
        <MemoryRouter>
          <AssignMigrationPlanModal
            archetype={archetype}
            profile={profile}
            assignedPlan={undefined}
            plans={[plan("1", "Java EE to Quarkus")]}
            isPlansError={false}
            linkTo={(pathname) => ({ to: pathname })}
            onClose={onClose}
          />
        </MemoryRouter>
      </NotificationsContext.Provider>
    );

    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveAccessibleDescription(
      "Applications in Java EE Application that target Quarkus 3.x are migrated with this plan."
    );
    const select = within(dialog).getByRole("combobox", {
      name: "Migration plan",
    });
    await waitFor(() => expect(select).toHaveFocus());

    await userEvent.selectOptions(select, "1");
    const save = within(dialog).getByRole("button", { name: "Save" });
    await userEvent.click(save);
    await waitFor(() =>
      expect(writes.assign).toEqual([
        { archetypeId: 1, targetProfileId: 11, planId: "1" },
      ])
    );

    // Save stays focusable, Cancel and Escape wait for the result.
    expect(save).toHaveAttribute("aria-disabled", "true");
    expect(save).toHaveFocus();
    expect(
      within(dialog).getByRole("button", { name: "Cancel" })
    ).toBeDisabled();
    await userEvent.keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();

    release();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(notifications.pushNotification).toHaveBeenCalledWith({
      title: "Migration plan for Quarkus 3.x updated",
      variant: "success",
    });
  });

  it("says plans could not be loaded and offers only Close", () => {
    render(
      <MemoryRouter>
        <AssignMigrationPlanModal
          archetype={archetype}
          profile={profile}
          assignedPlan={undefined}
          plans={[]}
          isPlansError
          linkTo={(pathname) => ({ to: pathname })}
          onClose={jest.fn()}
        />
      </MemoryRouter>
    );

    const dialog = screen.getByRole("dialog");
    expect(
      within(dialog).getByRole("heading", {
        name: "Danger alert: Migration plans could not be loaded",
      })
    ).toBeInTheDocument();
    expect(within(dialog).queryByRole("combobox")).toBeNull();
    expect(
      within(dialog).queryByRole("link", { name: "Go to migration plans" })
    ).toBeNull();
    expect(within(dialog).queryByRole("button", { name: "Save" })).toBeNull();
    expectOnlyClose(dialog);
  });

  it("keeps Save disabled until a plan is chosen, then assigns it", async () => {
    const { saved, release } = holdSaves();
    release();
    const { dialog, onClose, notifications } = renderModal();

    expect(dialog).toHaveAccessibleName("Assign migration plan");
    const select = within(dialog).getByRole("combobox", {
      name: "Migration plan",
    });
    expect(select).toHaveValue("");
    expect(
      within(select).getByRole("option", { name: "Select a migration plan" })
    ).toBeDisabled();
    const save = within(dialog).getByRole("button", { name: "Save" });
    expect(save).toBeDisabled();

    await userEvent.selectOptions(select, "OpenShift lift and shift");
    expect(save).toBeEnabled();
    await userEvent.click(save);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(saved).toEqual([
      { archetypeId: 1, targetProfileId: 11, planId: "2" },
    ]);
    expect(notifications.pushNotification).toHaveBeenCalledWith({
      title: "Migration plan for Quarkus 3.x updated",
      variant: "success",
    });
  });

  it("starts a change from the assigned plan and saves only a different one", async () => {
    const { saved, release } = holdSaves();
    release();
    const { dialog, onClose } = renderModal({ assignedPlan: javaEeToQuarkus });

    expect(dialog).toHaveAccessibleName("Change migration plan");
    const select = within(dialog).getByRole("combobox", {
      name: "Migration plan",
    });
    expect(select).toHaveValue("1");
    await waitFor(() => expect(select).toHaveFocus());
    const save = within(dialog).getByRole("button", { name: "Save" });
    expect(save).toBeDisabled();

    await userEvent.selectOptions(select, "OpenShift lift and shift");
    expect(save).toBeEnabled();
    await userEvent.selectOptions(select, "Java EE to Quarkus");
    expect(save).toBeDisabled();

    await userEvent.selectOptions(select, "OpenShift lift and shift");
    await userEvent.click(save);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(saved).toEqual([
      { archetypeId: 1, targetProfileId: 11, planId: "2" },
    ]);
  });

  it("closes on Escape or Cancel without saving", async () => {
    const { saved } = holdSaves();
    const { dialog, onClose } = renderModal({ assignedPlan: javaEeToQuarkus });

    await userEvent.selectOptions(
      within(dialog).getByRole("combobox", { name: "Migration plan" }),
      "OpenShift lift and shift"
    );
    await userEvent.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(1);
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Cancel" })
    );
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(saved).toEqual([]);
  });

  it("stays open with the choice when the save fails", async () => {
    const { release } = holdSaves(500);
    release();
    const { dialog, onClose, notifications } = renderModal();

    const select = within(dialog).getByRole("combobox", {
      name: "Migration plan",
    });
    await userEvent.selectOptions(select, "Java EE to Quarkus");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(notifications.pushNotification).toHaveBeenCalledWith(
        expect.objectContaining({ variant: "danger" })
      )
    );
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBe(dialog);
    expect(select).toHaveValue("1");
    const save = within(dialog).getByRole("button", { name: "Save" });
    await waitFor(() => expect(save).not.toHaveAttribute("aria-disabled"));
    expect(save).toBeEnabled();
    expect(
      within(dialog).getByRole("button", { name: "Cancel" })
    ).toBeEnabled();
  });

  it("offers the way to the migration plans page when none exist", async () => {
    const { dialog, onClose } = renderModal({ plans: [] });

    expect(
      within(dialog).getByRole("heading", {
        name: "Info alert: No migration plans yet",
      })
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText(
        "Create a migration plan, then assign it to Quarkus 3.x."
      )
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole("link", { name: "Go to migration plans" })
    ).toHaveAttribute("href", "/migration-plans");
    expect(within(dialog).queryByRole("combobox")).toBeNull();
    expectOnlyClose(dialog);

    await userEvent.click(within(dialog).getByText("Close"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
