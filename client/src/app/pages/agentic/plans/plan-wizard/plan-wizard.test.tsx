import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw/http";

import { Agent, MigrationPlan, ModelProjection, Skill } from "@app/agentic";
import { NotificationsContext } from "@app/components/NotificationsContext";
import {
  type AgenticWriteReplies,
  agenticError,
  defaultReply,
  recordAgenticWrites,
  recordProposedRequests,
  stubAgentic,
} from "@app/test-config/agentic-stubs";
import { withoutCapabilities } from "@app/test-config/capabilities";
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

const agents = [
  {
    id: "1",
    name: "Planner",
    model: { id: "m1", name: "Claude" },
    skills: [],
  },
  {
    id: "2",
    name: "Code Migrator",
    model: { id: "m2", name: "Llama" },
    skills: [{ id: "9", name: "EJB to CDI" }],
    skillCollections: [{ id: "1", name: "Java foundation" }],
  },
  // As the controller ships its Agents: no model.
  { id: "3", name: "Bare agent", model: { id: "", name: "" }, skills: [] },
] as unknown as Agent[];

const models = [
  {
    id: "m1",
    name: "Claude",
    provider: { id: "p", name: "Anthropic" },
    verificationStatus: "verified",
  },
  {
    id: "m2",
    name: "Llama",
    provider: { id: "p", name: "Local" },
    verificationStatus: "pending",
  },
] as ModelProjection[];

const plan = {
  id: "2",
  name: "Spring Boot to Quarkus",
  description: "Moves Spring Boot services.",
  migrationPaths: [],
  stages: [
    {
      id: "4",
      name: "Analyze",
      agent: { id: "1", name: "Planner" },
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

const otherPlan = { ...plan, id: "1", name: "Java EE to Quarkus" };

describe("PlanWizard", () => {
  beforeEach(() => {
    stubAgentic(server, {
      agents,
      models,
      plans: [otherPlan, plan],
      planSkillsResolve: { stages: [], everyStage: [] },
    });
    server.use(http.get("/hub/archetypes", () => HttpResponse.json([])));
  });

  const openWizard = (edited: MigrationPlan | null) => {
    const onClose = jest.fn();
    const notifications = createMockNotifications();
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const wizardOf = (shown: MigrationPlan | null) => (
      <QueryClientProvider client={queryClient}>
        <NotificationsContext.Provider value={notifications}>
          <PlanWizard isOpen plan={shown} onClose={onClose} />
        </NotificationsContext.Provider>
      </QueryClientProvider>
    );
    const { rerender } = render(wizardOf(edited));
    return {
      user: userEvent.setup(),
      onClose,
      pushNotification: notifications.pushNotification,
      /** The page behind the wizard reads everything again. */
      readAgain: async (read: MigrationPlan) => {
        rerender(wizardOf(read));
        await act(async () => {
          await queryClient.refetchQueries();
          await new Promise((resolve) => setTimeout(resolve));
        });
      },
    };
  };

  const recordWrites = (expected: AgenticWriteReplies<"plans">) =>
    recordAgenticWrites(server, "plans", expected);

  const button = (name: string | RegExp) =>
    screen.getByRole("button", { name });
  const field = (name: string | RegExp) =>
    screen.getByRole("textbox", { name });
  const expandStage = async (name: string) =>
    userEvent.click(
      await screen.findByRole("button", { name: `Details of ${name}` })
    );

  it("creates a plan, and shows a name the Hub refuses on the Name field", async () => {
    let isTaken = true;
    const writes = recordWrites({
      create: () =>
        isTaken
          ? agenticError(
              500,
              'agentworkflows.konveyor.io "new-plan" already exists'
            )
          : { ...plan, id: "9" },
    });
    const { user, onClose, pushNotification } = openWizard(null);
    await user.type(field(/^Name/), "New plan");
    await waitFor(() => expect(button("Next")).toBeEnabled());
    await user.click(button("Next"));

    expect(button("Next")).toBeDisabled();
    await user.type(field("Stage name"), "Migrate");
    // A plan keeps at least one stage.
    await user.click(button("Remove Migrate"));
    await user.click(button(/^Agent/));
    await user.click(await screen.findByRole("option", { name: /Planner/ }));
    await user.type(field("Instructions"), "Do it");
    await user.click(
      screen.getByRole("checkbox", {
        name: "Require approval after this stage",
      })
    );
    await user.click(button("Next"));
    await user.click(button("Next"));
    await user.click(button("Create"));

    expect(
      await screen.findByText("A migration plan with this name already exists.")
    ).toBeInTheDocument();
    expect(field(/^Name/)).toHaveValue("New plan");
    expect(button("Next")).toBeDisabled();
    expect(pushNotification).not.toHaveBeenCalled();

    isTaken = false;
    await user.type(field(/^Name/), " 2");
    await user.click(button("Review"));
    await waitFor(() => expect(button("Create")).toBeEnabled());
    await user.click(button("Create"));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(writes.create.at(-1)).toMatchObject({
      name: "New plan 2",
      stages: [
        {
          name: "Migrate",
          agent: { id: "1" },
          instructions: "Do it",
          requiresApproval: true,
        },
      ],
    });
    expect(pushNotification).toHaveBeenCalledWith({
      title: "Migration plan created",
      variant: "success",
    });
  });

  it("saves an edit, and does not take another plan's name", async () => {
    const writes = recordWrites({ update: defaultReply });
    const { user, onClose } = openWizard(plan);
    await user.clear(field(/^Name/));
    await user.type(field(/^Name/), "java ee TO quarkus!");
    expect(
      await screen.findByText("A migration plan with this name already exists.")
    ).toBeInTheDocument();
    expect(button("Next")).toBeDisabled();
    await user.clear(field(/^Name/));
    await user.type(field(/^Name/), "Renamed plan");
    await user.click(button("Stages"));
    await expandStage("Stage 1: Analyze");
    await user.type(field("Instructions"), " well");

    await user.click(button("Review"));
    expect(screen.getByText("Renamed plan")).toBeInTheDocument();
    expect(screen.getByText("Moves Spring Boot services.")).toBeInTheDocument();
    const [, analyze] = within(
      screen.getByRole("grid", { name: "Stages to review" })
    ).getAllByRole("row");
    expect(analyze).toHaveTextContent(/Analyze.*Planner.*Claude/);
    await waitFor(() => expect(button("Save")).toBeEnabled());
    await user.click(button("Save"));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(writes.update).toEqual([
      {
        id: "2",
        name: "Renamed plan",
        description: "Moves Spring Boot services.",
        stages: [
          {
            id: "4",
            name: "Analyze",
            agent: { id: "1" },
            instructions: "Analyze it well",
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
      },
    ]);
  });

  it("keeps what the user typed, and can be saved, when the plan and the lists are read again and fail", async () => {
    const { user, readAgain } = openWizard(plan);
    await waitFor(() => expect(button("Next")).toBeEnabled());
    await user.type(field(/^Description/), " And more.");

    const refused = () => agenticError(403);
    stubAgentic(server, { plans: refused, agents: refused, models: refused });
    await readAgain({ ...plan, description: "Another user's words." });
    expect(field(/^Description/)).toHaveValue(
      "Moves Spring Boot services. And more."
    );
    expect(screen.queryByText(/could not be loaded/)).toBeNull();
    await user.click(button("Review"));
    expect(button("Save")).toBeEnabled();
  });

  it("cannot be closed while a save runs, sends it once, and can save again after it failed", async () => {
    let answer = () => {};
    const answered = new Promise<void>((resolve) => (answer = resolve));
    const writes = recordWrites({
      update: async () => {
        await answered;
        return writes.update.length === 1
          ? agenticError(500, "internal error")
          : undefined;
      },
    });
    const { user, onClose, pushNotification } = openWizard(plan);
    await user.click(button("Review"));
    const save = button("Save");
    await waitFor(() => expect(save).toBeEnabled());
    await user.click(save);
    await waitFor(() => expect(writes.update).toHaveLength(1));
    // What is typed on another step now would not be saved.
    for (const name of ["Back", "Cancel", "Plan details", "Stages", "Skills"]) {
      expect(button(name)).toBeDisabled();
    }
    await user.click(save);
    await user.keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();

    answer();
    await waitFor(() =>
      expect(pushNotification).toHaveBeenCalledWith(
        expect.objectContaining({ variant: "danger" })
      )
    );
    expect(writes.update).toHaveLength(1);
    expect(onClose).not.toHaveBeenCalled();
    await waitFor(() => expect(button("Cancel")).toBeEnabled());
    await user.click(save);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(writes.update).toHaveLength(2);
  });

  it("says on Review which step is not valid, and opens it", async () => {
    const writes = recordWrites({});
    const { user } = openWizard(plan);
    await user.click(button("Stages"));
    await user.click(button("Add stage"));
    await user.click(button("Review"));
    await waitFor(() => expect(button("Save")).toBeEnabled());
    await user.click(button("Save"));
    expect(
      await screen.findByText("Some fields in Stages are not valid")
    ).toBeInTheDocument();
    expect(writes.update).toHaveLength(0);
    await user.click(button("Go to Stages"));
    expect(field("Stage name")).toBeInTheDocument();
  });

  it("says that the plans could not be loaded, and reads them again", async () => {
    stubAgentic(server, { plans: () => agenticError(403) });
    const { user } = openWizard(null);
    await user.type(field(/^Name/), "New plan");
    expect(
      await screen.findByText("Migration plans could not be loaded")
    ).toBeInTheDocument();
    // The name cannot be checked.
    expect(button("Next")).toBeDisabled();

    stubAgentic(server, { plans: [otherPlan] });
    await user.click(button("Try again"));
    await waitFor(() => expect(field(/^Name/)).toHaveFocus());
    await waitFor(() => expect(button("Next")).toBeEnabled());
  });

  it("says on Stages and on Review that the agents could not be loaded, and reads them again", async () => {
    stubAgentic(server, { agents: () => agenticError(403) });
    const { user } = openWizard(plan);
    await user.click(button("Review"));
    expect(
      await screen.findByText("Agents could not be loaded")
    ).toBeInTheDocument();
    expect(button("Save")).toBeDisabled();
    await user.click(button("Stages"));
    expect(screen.getByText("Agents could not be loaded")).toBeInTheDocument();
    expect(button("Next")).toBeDisabled();

    stubAgentic(server, { agents });
    await user.click(button("Try again"));
    await waitFor(() =>
      expect(button("Details of Stage 1: Analyze")).toHaveFocus()
    );
    expect(button("Next")).toBeEnabled();
  });

  it("says each agent's model and skills, and warns about a picked one that cannot run", async () => {
    const { user } = openWizard(plan);
    await user.click(button("Stages"));
    await expandStage("Stage 1: Analyze");
    expect(screen.queryByText(/Agents cannot use|has no model/)).toBeNull();

    const pick = async (name: string) => {
      await waitFor(() => expect(button(/^Agent/)).toBeEnabled());
      await user.click(button(/^Agent/));
      const option = await screen.findByRole("option", {
        name: new RegExp(name),
      });
      const text = option.textContent;
      await user.click(option);
      expect(button(/^Agent/)).toHaveTextContent(name);
      expect(button(/^Agent/)).toHaveFocus();
      return text;
    };
    expect(await pick("Code Migrator")).toContain(
      "Model: Llama · 1 skill, 1 collection"
    );
    expect(
      screen.getByText(
        "Agents cannot use Llama: it is pending, unreachable, or missing."
      )
    ).toBeInTheDocument();
    expect(await pick("Bare agent")).toContain("Model: None · No skills");
    // A run of the plan names one of the models that can be used.
    expect(screen.queryByText(/has no model/)).toBeNull();
  });

  it("keeps the agent of a saved stage that is no longer listed", async () => {
    stubAgentic(server, { agents: [agents[1]] });
    const writes = recordWrites({ update: defaultReply });
    const { user } = openWizard(plan);
    await user.click(button("Stages"));
    expect(await screen.findByText("Run by Planner")).toBeInTheDocument();
    await expandStage("Stage 1: Analyze");
    expect(button(/^Agent/)).toHaveTextContent("Planner");
    await user.type(field("Instructions"), " well");
    await user.click(button("Review"));
    await user.click(button("Save"));
    await waitFor(() => expect(writes.update).toHaveLength(1));
    expect(writes.update[0].stages[0].agent).toEqual({ id: "1" });
  });

  it("moves and removes stages, keeps focus beside them, and saves the new order", async () => {
    const writes = recordWrites({ update: defaultReply });
    const verify = { ...plan.stages[1], id: "6", name: "Verify", order: 3 };
    const { user } = openWizard({ ...plan, stages: [...plan.stages, verify] });
    await user.click(button("Stages"));
    const stages = () =>
      screen
        .getAllByRole("button", { name: /^Details of/ })
        .map((toggle) => toggle.getAttribute("aria-label"));

    button("Move Verify up").focus();
    await user.keyboard("{Enter}{Enter}");
    expect(stages()).toEqual([
      "Details of Stage 1: Verify",
      "Details of Stage 2: Analyze",
      "Details of Stage 3: Migrate",
    ]);
    expect(button("Move Verify up")).toHaveFocus();
    expect(screen.getByText("Verify is now stage 1 of 3.")).toHaveAttribute(
      "aria-live",
      "polite"
    );

    await user.click(button("Remove Analyze"));
    expect(button("Details of Stage 2: Migrate")).toHaveFocus();
    await user.click(button("Review"));
    await waitFor(() => expect(button("Save")).toBeEnabled());
    await user.click(button("Save"));
    await waitFor(() => expect(writes.update).toHaveLength(1));
    expect(writes.update[0].stages.map(({ name }) => name)).toEqual([
      "Verify",
      "Migrate",
    ]);
  });

  it("adds a stage on each press of Add stage, though the new name is empty", async () => {
    const { user } = openWizard(plan);
    await user.click(button("Stages"));
    const addStage = button("Add stage");
    await user.click(addStage);
    expect(field("Stage name")).toHaveFocus();
    // An error under the name would move the button before the release.
    await user.pointer({ keys: "[MouseLeft>]", target: addStage });
    expect(field("Stage name")).toHaveFocus();
    await user.pointer({ keys: "[/MouseLeft]", target: addStage });
    expect(screen.getAllByRole("button", { name: /^Remove/ })).toHaveLength(4);
  });

  it("closes only the open agent menu on Escape, then the wizard", async () => {
    const { user, onClose } = openWizard(plan);
    await user.click(button("Stages"));
    await expandStage("Stage 1: Analyze");
    await waitFor(() => expect(button(/^Agent/)).toBeEnabled());
    await user.click(button(/^Agent/));
    await screen.findByRole("option", { name: /Planner/ });
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("option")).toBeNull());
    expect(button(/^Agent/)).toHaveFocus();
    expect(onClose).not.toHaveBeenCalled();
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("offers only what the Hub stores, and asks for no proposed route, with every capability off", async () => {
    withoutCapabilities();
    stubAgentic(server, {
      skillCollections: [
        {
          id: "1",
          name: "Java foundation",
          description: "",
          skills: [{ id: "8", name: "Jakarta namespaces" }],
        },
      ],
      skills: [
        { id: "8", name: "Jakarta namespaces" },
        { id: "9", name: "EJB to CDI" },
      ].map((skill) => ({
        ...skill,
        description: "",
        sourceType: "inline",
        content: `# ${skill.name}`,
      })) as Skill[],
    });
    const writes = recordWrites({ update: defaultReply });
    const proposed = recordProposedRequests(server);
    const { user } = openWizard({
      ...plan,
      excludedSkills: [{ id: "9", name: "EJB to CDI" }],
    });
    // Without `entityDescriptions`, saved plans and stages keep their names.
    expect(field(/^Name/)).toHaveAttribute("readonly");
    expect(screen.queryByRole("textbox", { name: /^Description/ })).toBeNull();
    expect(screen.queryByText("Target profiles")).toBeNull();

    await user.click(button("Stages"));
    await expandStage("Stage 1: Analyze");
    expect(field("Stage name")).toHaveAttribute("readonly");
    expect(
      screen.getByRole("checkbox", { name: "Require approval for each action" })
    ).toBeChecked();
    await user.type(field("Instructions"), " well");

    // Composed from the agents and collections, read only.
    await user.click(button("Skills"));
    expect(
      await screen.findByRole("row", { name: /EJB to CDI/ })
    ).toHaveTextContent("Agent: Code Migrator");
    expect(
      screen.getByRole("row", { name: /Jakarta namespaces/ })
    ).toHaveTextContent("Collection: Java foundation");
    expect(screen.queryByRole("checkbox")).toBeNull();

    await user.click(button("Review"));
    expect(screen.queryByText("Excluded skills")).toBeNull();
    await user.click(button("Save"));
    await waitFor(() => expect(writes.update).toHaveLength(1));
    expect(writes.update[0]).not.toHaveProperty("excludedSkills");
    proposed.stop();
    expect(proposed.sent).toEqual([]);
  });
});
