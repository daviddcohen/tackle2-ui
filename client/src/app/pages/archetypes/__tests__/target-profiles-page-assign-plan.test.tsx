import userEvent from "@testing-library/user-event";

import { MigrationPlan } from "@app/agentic";
import {
  defaultReply,
  recordAgenticWrites,
} from "@app/test-config/agentic-stubs";
import {
  createMockNotifications,
  waitFor,
  within,
} from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import {
  mockUseHasSomeScopes,
  openRowAction,
  plans,
  renderPage,
  resetMockState,
  serve,
} from "./target-profiles-page.helpers";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);
jest.mock("react-router-dom", () => jest.requireActual("react-router-dom"));
jest.mock("@app/Constants", () => ({
  ...jest.requireActual("@app/Constants"),
  isAgenticEnabled: true,
}));
jest.mock("@app/auth", () => ({
  ...jest.requireActual("@app/auth"),
  useHasSomeScopes: (scopes: string[]) => mockUseHasSomeScopes(scopes),
}));

beforeEach(resetMockState);

const otherPlan: MigrationPlan = {
  ...plans[0],
  id: "3",
  name: "Java lift and shift",
  // Used by another archetype's profile: still offered.
  migrationPaths: [
    {
      archetype: { id: 3, name: "Legacy Java Application" },
      targetProfile: { id: 32, name: "Java 8 on OpenShift" },
    },
  ],
};

describe("TargetProfilesPage: assign migration plan", () => {
  it("lists the plans by name", async () => {
    serve({
      // Served in id order reversed: the select sorts by name.
      planList: [otherPlan, ...plans],
    });
    renderPage();

    const dialog = await openRowAction("Quarkus 3.x", "Change migration plan");
    expect(
      within(dialog)
        .getAllByRole("option")
        .map((option) => option.textContent)
    ).toEqual([
      "Select a migration plan",
      "Java EE to Quarkus",
      "Java lift and shift",
    ]);
  });

  it("changes the plan with Save, and says so", async () => {
    const notifications = createMockNotifications();
    serve({
      planList: [...plans, otherPlan],
    });
    const writes = recordAgenticWrites(server, "plans", {
      assign: defaultReply,
    });
    renderPage(undefined, notifications);

    const dialog = await openRowAction("Quarkus 3.x", "Change migration plan");
    expect(
      within(dialog).getByRole("heading", { name: "Change migration plan" })
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText(
        "Applications in Java EE Application that target Quarkus 3.x are migrated with this plan."
      )
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText(
        "A target profile uses one migration plan. Target profiles of several archetypes can share a plan."
      )
    ).toBeInTheDocument();
    const save = within(dialog).getByRole("button", { name: "Save" });
    expect(save).toBeDisabled();

    await userEvent.selectOptions(
      within(dialog).getByRole("combobox", { name: "Migration plan" }),
      "3"
    );
    await userEvent.click(save);

    await waitFor(() =>
      expect(writes.assign).toEqual([
        { archetypeId: 1, targetProfileId: 11, planId: "3" },
      ])
    );
    await waitFor(() =>
      expect(notifications.pushNotification).toHaveBeenCalledWith({
        title: "Migration plan for Quarkus 3.x updated",
        variant: "success",
      })
    );
  });

  it("offers the way to plans and only Close when none exist", async () => {
    serve({ planList: [] });
    renderPage();

    const dialog = await openRowAction("Quarkus 3.x", "Assign migration plan");
    expect(
      within(dialog).getByText("No migration plans yet")
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole("link", { name: "Go to migration plans" })
    ).toHaveAttribute("href", "/migration-plans");
    expect(within(dialog).queryByRole("button", { name: "Save" })).toBeNull();
    // The footer holds one secondary Close.
    expect(within(dialog).getByText("Close").closest("button")).toHaveClass(
      "pf-m-secondary"
    );
  });
});
