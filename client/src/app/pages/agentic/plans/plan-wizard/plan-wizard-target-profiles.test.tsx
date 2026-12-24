import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw/http";
import { MemoryRouter } from "react-router";

import { Agent, MigrationPlan } from "@app/agentic";
import { NotificationsContext } from "@app/components/NotificationsContext";
import {
  AgenticWriteLog,
  agenticError,
  defaultReply,
  recordAgenticWrites,
  stubAgentic,
} from "@app/test-config/agentic-stubs";
import {
  act,
  createMockNotifications,
  render,
  screen,
  waitFor,
  within,
} from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import { PlanWizard } from "./plan-wizard";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);

const mockGrantedScopes = { all: true, scopes: [] as string[] };
jest.mock("@app/auth", () => ({
  ...jest.requireActual("@app/auth"),
  useHasSomeScopes: (required: string[]) =>
    mockGrantedScopes.all ||
    required.some((scope) => mockGrantedScopes.scopes.includes(scope)),
}));

const agents = [
  {
    id: "2",
    name: "Code Migrator",
    model: { id: "m1", name: "Claude" },
    skills: [],
  },
] as unknown as Agent[];

// "Quarkus 3.x" is a profile of two archetypes.
const archetypes = [
  {
    id: 1,
    name: "Java EE Application",
    profiles: [
      { id: 11, name: "Quarkus 3.x" },
      { id: 12, name: "OpenJDK 21" },
    ],
  },
  {
    id: 2,
    name: "Spring Boot Application",
    profiles: [{ id: 21, name: "Quarkus 3.x" }],
  },
];

const quarkus = "Quarkus 3.x (Java EE Application)";
const springQuarkus = "Quarkus 3.x (Spring Boot Application)";
const openJdk = "OpenJDK 21 (Java EE Application)";

/** The plan Quarkus 3.x of Java EE Application uses. */
const plan = {
  id: "1",
  name: "Java EE to Quarkus",
  description: "",
  migrationPaths: [
    {
      archetype: { id: 1, name: "Java EE Application" },
      targetProfile: { id: 11, name: "Quarkus 3.x" },
    },
  ],
  stages: [
    {
      id: "4",
      name: "Migrate",
      agent: { id: "2", name: "Code Migrator" },
      instructions: "",
      requiresApproval: false,
      order: 1,
    },
  ],
} as unknown as MigrationPlan;

/** Another user moved the profile to another plan. */
const movedMeanwhile: MigrationPlan[] = [
  { ...plan, migrationPaths: [] },
  { ...plan, id: "2", name: "Other plan" },
];

describe("PlanWizard target profiles", () => {
  let writes: AgenticWriteLog<"plans">;

  beforeEach(() => {
    mockGrantedScopes.all = true;
    stubAgentic(server, {
      agents,
      plans: [plan],
      models: [],
      planSkillsResolve: { stages: [], everyStage: [] },
    });
    server.use(
      http.get("/hub/archetypes", () => HttpResponse.json(archetypes))
    );
    writes = recordAgenticWrites(server, "plans", {
      create: { ...plan, id: "9" },
      update: defaultReply,
      assign: defaultReply,
      unassign: defaultReply,
    });
  });

  const button = (name: string | RegExp) =>
    screen.getByRole("button", { name });
  const profilesInput = () =>
    screen.getByRole("combobox", { name: "Target profiles" });
  const itemsOf = (element: HTMLElement) =>
    within(element)
      .getAllByRole("listitem")
      .map((item) => item.textContent);

  const openWizard = (edited: MigrationPlan | null) => {
    const notifications = createMockNotifications();
    const pushNotification = notifications.pushNotification as jest.Mock;
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={queryClient}>
        <NotificationsContext.Provider value={notifications}>
          <PlanWizard isOpen plan={edited} onClose={jest.fn()} />
        </NotificationsContext.Provider>
      </QueryClientProvider>
    );
    const user = userEvent.setup();
    return {
      user,
      pushNotification,
      optionOf: async (name: string) => {
        await waitFor(() => expect(profilesInput()).toBeEnabled());
        if (screen.queryByRole("menu") == null) {
          await user.click(profilesInput());
        }
        return screen.findByRole("menuitem", {
          name: (text) => text.includes(name),
        });
      },
      readAgain: () =>
        act(async () => {
          await queryClient.refetchQueries();
          await new Promise((resolve) => setTimeout(resolve));
        }),
      /** Saves from Review, until the first toast. */
      save: async (name: "Create" | "Save") => {
        await waitFor(() => expect(button(name)).toBeEnabled());
        await user.click(button(name));
        await waitFor(() => expect(pushNotification).toHaveBeenCalled());
      },
    };
  };

  type Wizard = ReturnType<typeof openWizard>;

  const toggle = async ({ user, optionOf }: Wizard, ...names: string[]) => {
    for (const name of names) {
      await user.click(within(await optionOf(name)).getByRole("checkbox"));
    }
    await user.keyboard("{Escape}");
  };

  it("creates a plan for the picked profiles, and says on Review which one leaves its plan", async () => {
    const wizard = openWizard(null);
    const { user } = wizard;
    await user.type(screen.getByRole("textbox", { name: /^Name/ }), "New plan");
    await toggle(wizard, openJdk, quarkus);
    expect(
      itemsOf(screen.getByRole("list", { name: "Current selections" }))
    ).toEqual([openJdk, quarkus]);
    await user.click(button("Next"));
    await user.type(
      screen.getByRole("textbox", { name: "Stage name" }),
      "Migrate"
    );
    await user.click(button(/^Agent/));
    await user.click(await screen.findByRole("option"));
    await user.click(button("Next"));
    await user.click(button("Next"));

    expect(
      screen.getByText("1 target profile will move to this plan")
    ).toBeInTheDocument();
    expect(
      itemsOf(screen.getByRole("list", { name: "Uses Java EE to Quarkus" }))
    ).toEqual([quarkus]);
    await wizard.save("Create");
    const [{ planId }] = writes.assign;
    expect(writes.assign).toEqual([
      { archetypeId: 1, targetProfileId: 12, planId },
      { archetypeId: 1, targetProfileId: 11, planId },
    ]);
  });

  it("takes the plan from a cleared profile, links one whose change failed, and still writes the others", async () => {
    writes = recordAgenticWrites(server, "plans", {
      update: defaultReply,
      unassign: () => agenticError(403),
      assign: defaultReply,
    });
    const wizard = openWizard(plan);
    await toggle(wizard, quarkus, springQuarkus);
    await wizard.user.click(button("Review"));
    expect(
      screen.getByText("1 target profile will no longer use this plan")
    ).toBeInTheDocument();
    expect(screen.getByText(quarkus)).toBeInTheDocument();

    await wizard.save("Save");
    // The request names this plan, so that the Hub can leave a profile alone
    // that uses another one.
    expect(writes.unassign).toEqual([
      { archetypeId: 1, targetProfileId: 11, planId: "1" },
    ]);
    expect(writes.assign).toEqual([
      { archetypeId: 2, targetProfileId: 21, planId: "1" },
    ]);
    const [[updated], [failed]] = wizard.pushNotification.mock.calls;
    expect(updated.title).toBe("Migration plan updated");
    expect(failed).toMatchObject({
      title: "1 target profile was not changed",
      variant: "warning",
    });
    const { container } = render(<MemoryRouter>{failed.message}</MemoryRouter>);
    expect(itemsOf(container)).toEqual([`${quarkus} still uses this plan`]);
    expect(within(container).getByRole("link")).toHaveAttribute(
      "href",
      "/archetypes/1/target-profiles#target-profile-11"
    );
  });

  it("writes the user's own picks, and does not take back a profile that another user moved meanwhile", async () => {
    const wizard = openWizard(plan);
    await toggle(wizard, openJdk);
    stubAgentic(server, { plans: movedMeanwhile });
    await wizard.readAgain();
    await wizard.user.click(button("Review"));
    expect(screen.queryByText(/will move to this plan/)).toBeNull();
    expect(screen.queryByText(quarkus)).toBeNull();
    await wizard.save("Save");
    expect(writes.assign.map((write) => write.targetProfileId)).toEqual([12]);
    expect(writes.unassign).toEqual([]);
  });

  it("disables the field and writes no target profile when it is unknown which plan each one uses", async () => {
    const wizard = openWizard(plan);
    await toggle(wizard, openJdk);
    stubAgentic(server, { plans: [{ ...plan, migrationPaths: undefined }] });
    await wizard.readAgain();
    expect(
      screen.getByText("Target profiles could not be loaded")
    ).toBeInTheDocument();
    expect(profilesInput()).toBeDisabled();

    await wizard.user.click(button("Review"));
    expect(
      screen.getByText("Target profiles could not be loaded")
    ).toBeInTheDocument();
    expect(screen.getByText(quarkus)).toBeInTheDocument();
    expect(screen.queryByText(openJdk)).toBeNull();
    await wizard.save("Save");
    expect(writes.assign).toEqual([]);
    expect(writes.unassign).toEqual([]);
  });

  it("keeps the excluded skills of a changed stage when the plan's target profiles are unknown", async () => {
    const unread: MigrationPlan = {
      ...plan,
      migrationPaths: undefined,
      excludedSkills: [{ id: "77", name: "Quarkus best practices" }],
    };
    stubAgentic(server, { plans: [unread] });
    const wizard = openWizard(unread);
    await wizard.user.click(button("Stages"));
    await wizard.user.click(button("Add stage"));
    await wizard.user.type(
      screen.getByRole("textbox", { name: "Stage name" }),
      "Validate"
    );
    await waitFor(() => expect(button(/^Agent/)).toBeEnabled());
    await wizard.user.click(button(/^Agent/));
    await wizard.user.click(
      await screen.findByRole("option", { name: /Code Migrator/ })
    );
    await wizard.user.click(button("Review"));
    // The save drops exclusions only when the skills are read.
    await wizard.readAgain();
    await wizard.save("Save");
    expect(writes.update[0].stages).toHaveLength(2);
    expect(writes.update[0].excludedSkills).toEqual([{ id: "77" }]);
  });

  it("writes what Review showed at Save, though the profiles become unknown meanwhile", async () => {
    let answer = () => {};
    const answered = new Promise<void>((resolve) => (answer = resolve));
    writes = recordAgenticWrites(server, "plans", {
      update: () => answered,
      assign: defaultReply,
    });
    const wizard = openWizard(plan);
    await toggle(wizard, openJdk);
    await wizard.user.click(button("Review"));
    await waitFor(() => expect(button("Save")).toBeEnabled());
    await wizard.user.click(button("Save"));
    await waitFor(() => expect(writes.update).toHaveLength(1));
    stubAgentic(server, { plans: [{ ...plan, migrationPaths: undefined }] });
    await wizard.readAgain();
    answer();
    await waitFor(() =>
      expect(writes.assign.map((write) => write.targetProfileId)).toEqual([12])
    );
  });

  it("has no Target profiles field for a user who cannot write archetypes", async () => {
    mockGrantedScopes.all = false;
    mockGrantedScopes.scopes = [
      "agentic.workflows:get",
      "agentic.workflows:put",
    ];
    openWizard(plan);
    await screen.findByRole("textbox", { name: /^Name/ });
    expect(
      screen.queryByRole("combobox", { name: "Target profiles" })
    ).toBeNull();
  });
});
