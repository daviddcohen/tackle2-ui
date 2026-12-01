import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";

import { Agent, MigrationPlan, ModelProjection } from "@app/agentic";
import { NotificationsContext } from "@app/components/NotificationsContext";
import {
  AgenticWriteLog,
  type AgenticWriteReplies,
  agenticError,
  defaultReply,
  recordAgenticWrites,
  stubAgentic,
  stubAgenticError,
  stubAgenticPending,
} from "@app/test-config/agentic-stubs";
import { withCapabilities } from "@app/test-config/capabilities";
import {
  createMockNotifications,
  render,
  screen,
  waitFor,
  within,
} from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import { PlanWizard } from "./plan-wizard";

const agents = [
  {
    id: "1",
    name: "Migration Proposal Agent",
    model: { id: "m1", name: "Claude" },
    skills: [],
  },
  {
    id: "2",
    name: "Code Migrator",
    model: { id: "m1", name: "Claude" },
    skills: [{ id: "9", name: "Skill" }],
    skillCollections: [{ id: "1", name: "Collection" }],
  },
] as unknown as Agent[];

const plan = {
  id: "2",
  name: "Spring Boot to Quarkus",
  description: "  Moves Spring Boot services.  ",
  migrationPaths: [
    {
      archetype: { id: 1, name: "Java EE Application" },
      targetProfile: { id: 11, name: "Quarkus 3.x" },
    },
  ],
  stages: [
    {
      id: "4",
      name: "Analyze",
      agent: { id: "1", name: "Migration Proposal Agent" },
      instructions: "Analyze it",
      requiresApproval: true,
      order: 1,
    },
    {
      id: "5",
      name: "Migrate",
      agent: { id: "2", name: "Code Migrator" },
      instructions: "",
      requiresApproval: false,
      order: 2,
    },
  ],
} as unknown as MigrationPlan;

const otherPlan = {
  ...plan,
  id: "1",
  name: "Java EE to Quarkus",
} as MigrationPlan;

describe("PlanWizard", () => {
  let writes: AgenticWriteLog<"plans">;

  beforeEach(() => {
    stubAgentic(server, {
      agents,
      plans: [otherPlan, plan],
      models: [
        {
          id: "m1",
          name: "Claude",
          provider: { id: "p", name: "Anthropic" },
          verificationStatus: "pending",
        },
      ] as ModelProjection[],
      planSkillsResolve: {
        stages: [],
        everyStage: [{ skills: [] }],
        skills: [],
      } as never,
    });
    expectWrites({});
  });

  /** Records the plan writes; only those in `expected` succeed. */
  const expectWrites = (expected: AgenticWriteReplies<"plans">) => {
    writes = recordAgenticWrites(server, "plans", expected);
  };

  const nameInput = () => screen.getByRole("textbox", { name: /terms\.name/ });
  const nextButton = () => screen.getByRole("button", { name: "Next" });
  const descriptionInput = () =>
    screen.getByRole("textbox", { name: /terms\.description/ });

  it("rejects a new name that gives another Plan's resource name", async () => {
    const user = userEvent.setup();
    render(<PlanWizard isOpen plan={null} onClose={jest.fn()} />);
    await waitFor(() =>
      expect(screen.queryByText("agentic.plan.loadingPlans")).toBeNull()
    );

    for (const taken of ["  java ee TO quarkus ", "java-ee-to-quarkus!"]) {
      await user.clear(nameInput());
      await user.type(nameInput(), taken);
      expect(
        await screen.findByText("agentic.plan.validation.nameDuplicate")
      ).toBeInTheDocument();
      expect(nextButton()).toBeDisabled();
    }

    await user.clear(nameInput());
    await user.type(nameInput(), "Java EE to Quarkus 3");
    await waitFor(() => expect(nextButton()).toBeEnabled());
    expect(
      screen.queryByText("agentic.plan.validation.nameDuplicate")
    ).toBeNull();

    await user.clear(nameInput());
    expect(nextButton()).toBeDisabled();
  });

  it("keeps the name of an edit read-only", async () => {
    render(<PlanWizard isOpen plan={plan} onClose={jest.fn()} />);
    await waitFor(() => expect(nameInput()).toHaveValue(plan.name));
    expect(nameInput()).toBeDisabled();
    expect(screen.getByText("agentic.common.nameReadOnly")).toBeInTheDocument();
    await waitFor(() => expect(nextButton()).toBeEnabled());
  });

  it("fetches the plans list for a new plan's name only, not for an edit", async () => {
    // On the Hub the list is every workflow and every run.
    let listRequests = 0;
    stubAgentic(server, {
      plans: ({ id }) => {
        if (id == null) listRequests += 1;
        return [otherPlan, plan];
      },
    });
    const { unmount } = render(
      <PlanWizard isOpen plan={plan} onClose={jest.fn()} />
    );
    await waitFor(() => expect(nextButton()).toBeEnabled());
    expect(listRequests).toBe(0);
    unmount();

    render(<PlanWizard isOpen plan={null} onClose={jest.fn()} />);
    await waitFor(() => expect(listRequests).toBe(1));
  });

  it("says, in order, that plans failed, that they load, then what is wrong with the name", async () => {
    stubAgenticError(server, "plans", 500);
    const user = userEvent.setup();
    const { unmount } = render(
      <PlanWizard isOpen plan={null} onClose={jest.fn()} />
    );
    await user.type(nameInput(), "a".repeat(121));
    await screen.findByText("agentic.plan.plansLoadFailed", undefined, {
      timeout: 5000,
    });
    // The load error describes the field, as an error (PF's error status
    // text), in place of the field's own error.
    expect(nameInput()).toHaveAccessibleDescription(
      "agentic.plan.plansLoadFailed : error status;"
    );
    expect(
      screen.queryByText("agentic.plan.validation.nameMaximum")
    ).toBeNull();
    unmount();

    stubAgenticPending(server, "plans");
    render(<PlanWizard isOpen plan={null} onClose={jest.fn()} />);
    await user.type(nameInput(), "a".repeat(121));
    expect(screen.getByText("agentic.plan.loadingPlans")).toBeInTheDocument();
    expect(
      screen.queryByText("agentic.plan.validation.nameMaximum")
    ).toBeNull();
  }, 10000);

  it("shows the name's own error once the plans load", async () => {
    const user = userEvent.setup();
    render(<PlanWizard isOpen plan={null} onClose={jest.fn()} />);
    await user.type(nameInput(), "a".repeat(121));
    expect(
      await screen.findByText("agentic.plan.validation.nameMaximum")
    ).toBeInTheDocument();
    expect(screen.queryByText("agentic.plan.loadingPlans")).toBeNull();
    expect(nameInput()).toHaveAccessibleDescription(
      expect.stringContaining("agentic.plan.validation.nameMaximum")
    );
  });

  it("saves an edit with id-only references and keeps existing stage ids", async () => {
    expectWrites({ update: defaultReply });
    const user = userEvent.setup();
    const onClose = jest.fn();
    render(<PlanWizard isOpen plan={plan} onClose={onClose} />);
    await waitFor(() => expect(nextButton()).toBeEnabled());
    await user.click(nextButton());
    await waitFor(() => expect(nextButton()).toBeEnabled());
    await user.click(nextButton());
    // The Skills step never blocks Next.
    await user.click(nextButton());
    await user.click(
      await screen.findByRole("button", { name: "actions.save" })
    );

    await waitFor(() => expect(writes.update).toHaveLength(1));
    expect(writes.update[0]).toEqual({
      id: "2",
      name: "Spring Boot to Quarkus",
      // No target profiles: they are assigned on the target profile side.
      description: "Moves Spring Boot services.",
      stages: [
        {
          id: "4",
          name: "Analyze",
          agent: { id: "1" },
          instructions: "Analyze it",
          requiresApproval: true,
        },
        {
          id: "5",
          name: "Migrate",
          agent: { id: "2" },
          instructions: "",
          requiresApproval: false,
        },
      ],
    });
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it("opens every step in edit mode, with the stages collapsed", async () => {
    render(<PlanWizard isOpen plan={plan} onClose={jest.fn()} />);
    await waitFor(() => expect(nameInput()).toHaveValue(plan.name));
    const user = userEvent.setup();
    await user.click(
      screen.getByRole("button", { name: "agentic.plan.stages" })
    );
    expect(
      await screen.findAllByText("agentic.plan.runBy", { exact: false })
    ).toHaveLength(2);
    expect(screen.queryByRole("textbox", { name: /stageName/ })).toBeNull();
  });

  it("warns in edit mode that changes apply to the target profiles using the plan", async () => {
    render(<PlanWizard isOpen plan={plan} onClose={jest.fn()} />);
    await waitFor(() => expect(nameInput()).toHaveValue(plan.name));
    expect(
      screen.getByText("agentic.plan.usedByTargetProfiles")
    ).toBeInTheDocument();
  });

  it("has no usage warning when creating a plan", async () => {
    render(<PlanWizard isOpen plan={null} onClose={jest.fn()} />);
    await screen.findByRole("textbox", { name: /terms\.name/ });
    expect(screen.queryByText("agentic.plan.usedByTargetProfiles")).toBeNull();
  });

  it("describes each agent option and warns about an unverified model", async () => {
    const user = userEvent.setup();
    render(<PlanWizard isOpen plan={null} onClose={jest.fn()} />);
    await user.type(nameInput(), "New plan");
    await waitFor(() => expect(nextButton()).toBeEnabled());
    await user.click(nextButton());

    await user.click(
      screen.getByRole("button", { name: /agentic\.entity\.agent/ })
    );
    const option = await screen.findByRole("option", { name: /Code Migrator/ });
    expect(option).toHaveTextContent("agentic.plan.agentOption");
    await user.click(option);
    expect(
      screen.getByText("agentic.plan.agentModelNotVerified")
    ).toBeInTheDocument();
    // What is attached to the agent; the Skills step shows what stages get.
    expect(screen.getByText("agentic.plan.agentHasSkills")).toBeInTheDocument();
  });

  it("warns when the chosen agent's model is not among the models", async () => {
    stubAgentic(server, { models: [] });
    render(<PlanWizard isOpen plan={plan} onClose={jest.fn()} />);
    await waitFor(() => expect(nameInput()).toHaveValue(plan.name));
    const user = userEvent.setup();
    await user.click(
      screen.getByRole("button", { name: "agentic.plan.stages" })
    );
    const [firstToggle] = await screen.findAllByRole("button", {
      name: "agentic.plan.stageDetails",
      expanded: false,
    });
    await user.click(firstToggle);
    expect(
      await screen.findByText("agentic.plan.agentModelNotVerified")
    ).toBeInTheDocument();
    // Migration Proposal Agent has no skills and no collections.
    expect(
      screen.getByText("agentic.plan.agentHasNoSkills")
    ).toBeInTheDocument();
  });

  it("says the verified model and the agent's skills on one line, without the agent's name", async () => {
    stubAgentic(server, {
      models: [
        {
          id: "m1",
          name: "Claude",
          provider: { id: "p", name: "Anthropic" },
          verificationStatus: "verified",
        },
      ] as ModelProjection[],
    });
    render(<PlanWizard isOpen plan={plan} onClose={jest.fn()} />);
    await waitFor(() => expect(nameInput()).toHaveValue(plan.name));
    const user = userEvent.setup();
    await user.click(
      screen.getByRole("button", { name: "agentic.plan.stages" })
    );
    const toggles = await screen.findAllByRole("button", {
      name: "agentic.plan.stageDetails",
      expanded: false,
    });
    // Stage 2: Code Migrator, which has a skill and a collection.
    await user.click(toggles[1]);
    expect(
      await screen.findByText("agentic.plan.agentModelAndSkills")
    ).toBeInTheDocument();
    expect(screen.queryByText("agentic.plan.agentHasSkills")).toBeNull();
    await user.click(toggles[0]);
    // Migration Proposal Agent has no skills.
    expect(
      await screen.findByText("agentic.plan.agentModelNoSkills")
    ).toBeInTheDocument();
  });

  it("keeps unsaved edits when the plan refetches while the wizard is open", async () => {
    const { rerender } = render(
      <PlanWizard isOpen plan={plan} onClose={jest.fn()} />
    );
    await waitFor(() => expect(nameInput()).toHaveValue(plan.name));
    const user = userEvent.setup();
    await user.clear(descriptionInput());
    await user.type(descriptionInput(), "Edited description");
    rerender(<PlanWizard isOpen plan={{ ...plan }} onClose={jest.fn()} />);
    expect(descriptionInput()).toHaveValue("Edited description");

    rerender(<PlanWizard isOpen={false} plan={plan} onClose={jest.fn()} />);
    rerender(<PlanWizard isOpen plan={plan} onClose={jest.fn()} />);
    await waitFor(() =>
      expect(descriptionInput()).toHaveValue(plan.description)
    );
  });

  it("keeps Next and Save disabled in edit mode while agents fail to load", async () => {
    stubAgenticError(server, "agents", 500);
    const user = userEvent.setup();
    render(<PlanWizard isOpen plan={plan} onClose={jest.fn()} />);
    await user.click(
      screen.getByRole("button", { name: "agentic.plan.stages" })
    );
    // Each closed card says why.
    expect(
      await screen.findAllByText("agentic.plan.agentsLoadFailed", undefined, {
        timeout: 5000,
      })
    ).toHaveLength(2);
    expect(nextButton()).toBeDisabled();
    await user.click(
      screen.getByRole("button", { name: "agentic.plan.reviewStep" })
    );
    expect(screen.getByRole("button", { name: "actions.save" })).toBeDisabled();
  }, 10000);

  it("keeps Next disabled until migration plans load, to check the name", async () => {
    stubAgenticError(server, "plans", 500);
    const user = userEvent.setup();
    render(<PlanWizard isOpen plan={null} onClose={jest.fn()} />);
    await user.type(nameInput(), "New plan");
    expect(
      await screen.findByText("agentic.plan.plansLoadFailed", undefined, {
        timeout: 5000,
      })
    ).toBeInTheDocument();
    expect(nextButton()).toBeDisabled();
  });

  it("has no migration path step: details, stages, skills and review", () => {
    render(<PlanWizard isOpen plan={plan} onClose={jest.fn()} />);
    const nav = screen.getByRole("navigation");
    expect(
      within(nav)
        .getAllByRole("button")
        .map((step) => step.textContent)
    ).toEqual([
      "agentic.plan.detailsStep",
      "agentic.plan.stages",
      "agentic.plan.skillsStep",
      "agentic.plan.reviewStep",
    ]);
  });

  it("creates a plan without target profiles and says where to assign it", async () => {
    expectWrites({ create: { ...plan, id: "9" } });
    const user = userEvent.setup();
    const notifications = createMockNotifications();
    const onClose = jest.fn();
    render(
      <NotificationsContext.Provider value={notifications}>
        <PlanWizard isOpen plan={null} onClose={onClose} />
      </NotificationsContext.Provider>
    );
    await user.type(nameInput(), "New plan");
    await waitFor(() => expect(nextButton()).toBeEnabled());
    await user.click(nextButton());
    await user.type(
      screen.getByRole("textbox", { name: /stageName/ }),
      "Migrate"
    );
    await user.click(
      screen.getByRole("button", { name: /agentic\.entity\.agent/ })
    );
    await user.click(
      await screen.findByRole("option", { name: /Code Migrator/ })
    );
    await waitFor(() => expect(nextButton()).toBeEnabled());
    await user.click(nextButton());
    await user.click(nextButton());
    await user.click(
      await screen.findByRole("button", { name: "actions.create" })
    );

    await waitFor(() => expect(writes.create).toHaveLength(1));
    expect(writes.create[0]).not.toHaveProperty("migrationPath");
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    const [{ title, message }] = (notifications.pushNotification as jest.Mock)
      .mock.calls[0];
    expect(title).toBe("agentic.plan.created");
    render(<MemoryRouter>{message}</MemoryRouter>);
    expect(
      screen.getByText("agentic.plan.createdAssignHint", { exact: false })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "agentic.execution.goToArchetypes" })
    ).toHaveAttribute("href", "/archetypes");
  });
  /** Create mode through every step to Review, with one stage. */
  const createToReview = async (
    user: ReturnType<typeof userEvent.setup>,
    name = "New plan"
  ) => {
    await user.type(nameInput(), name);
    await waitFor(() => expect(nextButton()).toBeEnabled());
    await user.click(nextButton());
    await user.type(
      screen.getByRole("textbox", { name: /stageName/ }),
      "Migrate"
    );
    await user.click(
      screen.getByRole("button", { name: /agentic\.entity\.agent/ })
    );
    await user.click(
      await screen.findByRole("option", { name: /Code Migrator/ })
    );
    await waitFor(() => expect(nextButton()).toBeEnabled());
    await user.click(nextButton());
    await user.click(nextButton());
  };

  it("shows a name the Hub says exists on the Name field, on Plan details", async () => {
    expectWrites({
      create: agenticError(
        500,
        'agentworkflows.konveyor.io "new-plan" already exists'
      ),
    });
    const user = userEvent.setup();
    const notifications = createMockNotifications();
    render(
      <NotificationsContext.Provider value={notifications}>
        <PlanWizard isOpen plan={null} onClose={jest.fn()} />
      </NotificationsContext.Provider>
    );
    await createToReview(user);
    await user.click(
      await screen.findByRole("button", { name: "actions.create" })
    );

    expect(
      await screen.findByText("agentic.plan.validation.nameDuplicate")
    ).toBeInTheDocument();
    expect(nameInput()).toHaveValue("New plan");
    expect(nextButton()).toBeDisabled();
    expect(writes.create).toHaveLength(1);
    expect(notifications.pushNotification).not.toHaveBeenCalled();
  });

  it("shows a name the server refuses on the Name field, with its reason", async () => {
    expectWrites({
      create: agenticError(
        500,
        'AgentWorkflow.konveyor.io "new-plan" is invalid: metadata.name: Invalid value: "new-plan": must be no more than 63 characters'
      ),
    });
    const user = userEvent.setup();
    const notifications = createMockNotifications();
    render(
      <NotificationsContext.Provider value={notifications}>
        <PlanWizard isOpen plan={null} onClose={jest.fn()} />
      </NotificationsContext.Provider>
    );
    await createToReview(user);
    await user.click(
      await screen.findByRole("button", { name: "actions.create" })
    );

    expect(
      await screen.findByText("agentic.plan.validation.nameRejected")
    ).toBeInTheDocument();
    expect(nameInput()).toHaveValue("New plan");
    expect(writes.create).toHaveLength(1);
    expect(notifications.pushNotification).not.toHaveBeenCalled();
  });

  it("keeps a name the server refuses on the Name field when the plans refetch", async () => {
    // The failed create refetches the plans; another user's new plan
    // changes the list.
    const planReads: string[] = [];
    stubAgentic(server, {
      plans: () => {
        planReads.push("plans");
        return planReads.length === 1
          ? [otherPlan, plan]
          : [otherPlan, plan, { ...plan, id: "9", name: "Another plan" }];
      },
    });
    expectWrites({
      create: agenticError(
        500,
        'AgentWorkflow.konveyor.io "new-plan" is invalid: metadata.name: Invalid value: "new-plan": must be no more than 63 characters'
      ),
    });
    const user = userEvent.setup();
    render(
      <NotificationsContext.Provider value={createMockNotifications()}>
        <PlanWizard isOpen plan={null} onClose={jest.fn()} />
      </NotificationsContext.Provider>
    );
    await createToReview(user);
    await user.click(
      await screen.findByRole("button", { name: "actions.create" })
    );

    expect(
      await screen.findByText("agentic.plan.validation.nameRejected")
    ).toBeInTheDocument();
    await waitFor(() => expect(planReads.length).toBeGreaterThan(1));
    // Past the refetch's render: the server's reason is still shown.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(
      screen.getByText("agentic.plan.validation.nameRejected")
    ).toBeInTheDocument();
  });

  it("keeps the danger toast for other create errors", async () => {
    expectWrites({ create: agenticError(500, "internal error") });
    const user = userEvent.setup();
    const notifications = createMockNotifications();
    const onClose = jest.fn();
    render(
      <NotificationsContext.Provider value={notifications}>
        <PlanWizard isOpen plan={null} onClose={onClose} />
      </NotificationsContext.Provider>
    );
    await createToReview(user);
    await user.click(
      await screen.findByRole("button", { name: "actions.create" })
    );
    await waitFor(() =>
      expect(notifications.pushNotification).toHaveBeenCalledWith(
        expect.objectContaining({ variant: "danger" })
      )
    );
    expect(
      screen.getByRole("button", { name: "actions.create" })
    ).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("closes only the open agent menu on Escape", async () => {
    const user = userEvent.setup();
    const onClose = jest.fn();
    render(<PlanWizard isOpen plan={null} onClose={onClose} />);
    await user.type(nameInput(), "New plan");
    await waitFor(() => expect(nextButton()).toBeEnabled());
    await user.click(nextButton());
    const toggle = screen.getByRole("button", {
      name: /agentic\.entity\.agent/,
    });
    await user.click(toggle);
    await screen.findByRole("option", { name: /Code Migrator/ });

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("option")).toBeNull());
    expect(toggle).toHaveFocus();
    expect(onClose).not.toHaveBeenCalled();

    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("closes on Escape from an expanded stage toggle", async () => {
    const user = userEvent.setup();
    const onClose = jest.fn();
    render(<PlanWizard isOpen plan={plan} onClose={onClose} />);
    await user.click(
      screen.getByRole("button", { name: "agentic.plan.stages" })
    );
    const [toggle] = await screen.findAllByRole("button", {
      name: "agentic.plan.stageDetails",
      expanded: false,
    });
    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(toggle).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("says under an emptied stage name that it is required", async () => {
    const user = userEvent.setup();
    render(<PlanWizard isOpen plan={plan} onClose={jest.fn()} />);
    await user.click(
      screen.getByRole("button", { name: "agentic.plan.stages" })
    );
    const [toggle] = await screen.findAllByRole("button", {
      name: "agentic.plan.stageDetails",
      expanded: false,
    });
    await user.click(toggle);
    const [stageName] = await screen.findAllByRole("textbox", {
      name: /agentic\.plan\.stageName/,
    });
    await user.clear(stageName);
    expect(
      await screen.findByText("agentic.plan.validation.stageNameRequired")
    ).toBeInTheDocument();
  });

  it("locks a saved stage's name without display names, not a new stage's", async () => {
    withCapabilities({ entityDescriptions: false });
    const user = userEvent.setup();
    render(<PlanWizard isOpen plan={plan} onClose={jest.fn()} />);
    await user.click(
      screen.getByRole("button", { name: "agentic.plan.stages" })
    );
    const [toggle] = await screen.findAllByRole("button", {
      name: "agentic.plan.stageDetails",
      expanded: false,
    });
    await user.click(toggle);
    const [saved] = await screen.findAllByRole("textbox", {
      name: /agentic\.plan\.stageName/,
    });
    expect(saved).toBeDisabled();
    expect(screen.getByText("agentic.common.nameReadOnly")).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: /agentic\.plan\.addStage/ })
    );
    const names = await screen.findAllByRole("textbox", {
      name: /agentic\.plan\.stageName/,
    });
    expect(names.at(-1)).toBeEnabled();
  });

  it("keeps a saved stage's name editable with display names", async () => {
    const user = userEvent.setup();
    render(<PlanWizard isOpen plan={plan} onClose={jest.fn()} />);
    await user.click(
      screen.getByRole("button", { name: "agentic.plan.stages" })
    );
    const [toggle] = await screen.findAllByRole("button", {
      name: "agentic.plan.stageDetails",
      expanded: false,
    });
    await user.click(toggle);
    const [saved] = await screen.findAllByRole("textbox", {
      name: /agentic\.plan\.stageName/,
    });
    expect(saved).toBeEnabled();
  });

  it("says the run pauses after a stage that requires approval", async () => {
    const user = userEvent.setup();
    render(<PlanWizard isOpen plan={plan} onClose={jest.fn()} />);
    await user.click(
      screen.getByRole("button", { name: "agentic.plan.stages" })
    );
    const [toggle] = await screen.findAllByRole("button", {
      name: "agentic.plan.stageDetails",
      expanded: false,
    });
    await user.click(toggle);
    expect(
      await screen.findByText("agentic.plan.requireApprovalDescription")
    ).toBeInTheDocument();
    expect(
      screen.queryByText("agentic.plan.requireApprovalDescriptionLive")
    ).toBeNull();
    expect(
      screen.getAllByRole("checkbox", { name: "agentic.plan.requireApproval" })
    ).not.toHaveLength(0);
  });

  it("says approval is asked in the live session without durable approvals", async () => {
    withCapabilities({ stageApproval: false });
    const user = userEvent.setup();
    render(<PlanWizard isOpen plan={plan} onClose={jest.fn()} />);
    await user.click(
      screen.getByRole("button", { name: "agentic.plan.stages" })
    );
    const [toggle] = await screen.findAllByRole("button", {
      name: "agentic.plan.stageDetails",
      expanded: false,
    });
    await user.click(toggle);
    expect(
      await screen.findByText("agentic.plan.requireApprovalDescriptionLive")
    ).toBeInTheDocument();
    expect(
      screen.queryByText("agentic.plan.requireApprovalDescription")
    ).toBeNull();
    // The agent asks before each action, not after the stage.
    expect(
      screen.getAllByRole("checkbox", {
        name: "agentic.plan.requireApprovalLive",
      })
    ).not.toHaveLength(0);
    expect(
      screen.queryByRole("checkbox", { name: "agentic.plan.requireApproval" })
    ).toBeNull();
  });

  it("closes on Escape from an expanded Review row toggle", async () => {
    const user = userEvent.setup();
    const onClose = jest.fn();
    render(<PlanWizard isOpen plan={plan} onClose={onClose} />);
    await user.click(
      screen.getByRole("button", { name: "agentic.plan.reviewStep" })
    );
    const review = await screen.findByRole("grid", {
      name: "agentic.plan.stagesToReview",
    });
    const toggle = within(review).getByRole("button", {
      name: "Analyze Details",
    });
    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("has no description without plan descriptions, and sends none", async () => {
    withCapabilities({ entityDescriptions: false });
    expectWrites({ update: defaultReply });
    const user = userEvent.setup();
    render(<PlanWizard isOpen plan={plan} onClose={jest.fn()} />);
    await waitFor(() => expect(nameInput()).toHaveValue(plan.name));
    expect(
      screen.queryByRole("textbox", { name: /terms\.description/ })
    ).toBeNull();
    await user.click(
      screen.getByRole("button", { name: "agentic.plan.reviewStep" })
    );
    expect(screen.queryByText("terms.description")).toBeNull();
    const save = screen.getByRole("button", { name: "actions.save" });
    await waitFor(() => expect(save).toBeEnabled());
    await user.click(save);
    await waitFor(() => expect(writes.update).toHaveLength(1));
    expect(writes.update[0].description).toBe("");
  });

  it("has no usage warning and no assign hint without target profile plans", async () => {
    withCapabilities({ targetProfilePlans: false });
    const { unmount } = render(
      <PlanWizard isOpen plan={plan} onClose={jest.fn()} />
    );
    await waitFor(() => expect(nameInput()).toHaveValue(plan.name));
    expect(screen.queryByText("agentic.plan.usedByTargetProfiles")).toBeNull();
    unmount();

    expectWrites({ create: { ...plan, id: "9" } });
    const user = userEvent.setup();
    const notifications = createMockNotifications();
    render(
      <NotificationsContext.Provider value={notifications}>
        <PlanWizard isOpen plan={null} onClose={jest.fn()} />
      </NotificationsContext.Provider>
    );
    await createToReview(user);
    await user.click(
      await screen.findByRole("button", { name: "actions.create" })
    );
    await waitFor(() =>
      expect(notifications.pushNotification).toHaveBeenCalledWith({
        title: "agentic.plan.created",
        message: undefined,
        variant: "success",
      })
    );
  });
});
