import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render as renderPlain } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { rest } from "msw";
import { MemoryRouter } from "react-router-dom";

import { Agent, ModelProjection, Skill, SkillCollection } from "@app/agentic";
import { hub } from "@app/api/rest";
import { NotificationsContext } from "@app/components/NotificationsContext";
import { agenticKeys } from "@app/queries/agentic";
import {
  AgenticFixtures,
  agenticError,
  recordAgenticWrites,
  stubAgentic,
  stubAgenticPending,
} from "@app/test-config/agentic-stubs";
import { withCapabilities } from "@app/test-config/capabilities";
import {
  act,
  createMockNotifications,
  render,
  screen,
  waitFor,
  within,
} from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import { AgentTestModal, AgentTestTarget } from "./agent-test-modal";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);

const mockGrantedScopes: { all: boolean; scopes: string[] } = {
  all: true,
  scopes: [],
};
jest.mock("@app/auth", () => ({
  ...jest.requireActual("@app/auth"),
  useHasSomeScopes: (required: string[]) =>
    mockGrantedScopes.all ||
    required.some((scope) => mockGrantedScopes.scopes.includes(scope)),
}));
afterEach(() => {
  mockGrantedScopes.all = true;
  mockGrantedScopes.scopes = [];
});

const makeAgent = (
  id: string,
  name: string,
  extra: Partial<Agent> = {}
): Agent => ({
  id,
  name,
  description: "",
  model: { id: "1", name: "Model" },
  skills: [],
  prompt: "",
  capabilities: [],
  parameters: [],
  ...extra,
});

const makeSkill = (
  id: string,
  name: string,
  extra: Partial<Skill> = {}
): Skill => ({
  id,
  name,
  description: "",
  sourceType: "inline",
  ...extra,
});

const skills: Skill[] = [
  makeSkill("1", "Spring Boot 3 upgrade", {
    description: "Jakarta namespace and Java 17.",
  }),
  makeSkill("2", "Corporate coding standards", { loadPolicy: "rule" }),
  makeSkill("3", "Incremental transformation workflow", {
    loadPolicy: "rule",
  }),
  makeSkill("4", "Quarkus best practices"),
];
const collections: SkillCollection[] = [
  {
    id: "10",
    name: "Java modernization foundation",
    description: "",
    skills: [{ id: "4", name: "Quarkus best practices" }],
  },
];
// Has skill 3 directly and skill 4 through its collection.
const codeMigrator = makeAgent("2", "Code Migrator", {
  skills: [{ id: "3", name: "Incremental transformation workflow" }],
  skillCollections: [{ id: "10", name: "Java modernization foundation" }],
});
const testRunner = makeAgent("4", "Test Runner");
const springBoot = skills[0];
// An Agent with no gateway, as the controller ships its default Agents.
const modelless = makeAgent("5", "Bare agent", { model: { id: "", name: "" } });
const organizationDefault: ModelProjection = {
  id: "1",
  name: "Model",
  provider: { id: "1", name: "Provider" },
  model: "model-id",
  verificationStatus: "verified",
  isOrganizationDefault: true,
};

/** The branch the dialog proposes: new on every opening, like the Run dialog's. */
const freshBranch = expect.stringMatching(/^konveyor\/migration-\d+$/);

const failing = agenticError(403);
/** Reads held until the test ends: still loading. */
const pending = "pending";

/** Answers the held applications read once the test is over. */
let releaseApplications: () => void = () => undefined;
afterEach(() => releaseApplications());
/** Answers the held credentials read. */
let releaseIdentities: () => void = () => undefined;
afterEach(() => releaseIdentities());

const serve = ({
  skillsResolver = skills,
  collectionsResolver = collections,
  agentsResolver = [codeMigrator, testRunner],
  models = [organizationDefault],
  applications = "served",
  sourceBranch,
  repository = true,
  credentials = "linked",
  identitiesHeld = false,
}: {
  skillsResolver?: AgenticFixtures["skills"] | typeof pending;
  collectionsResolver?: AgenticFixtures["skillCollections"];
  agentsResolver?: AgenticFixtures["agents"];
  models?: AgenticFixtures["models"];
  applications?: "served" | "failing" | typeof pending;
  /** The application's source branch, when its repository names one. */
  sourceBranch?: string;
  /** Whether the application has a source repository. */
  repository?: boolean;
  /**
   * The source credential a run pushes with: linked to the application,
   * none on the Hub, a Hub default, or none linked and the Hub's
   * credentials not readable.
   */
  credentials?: "linked" | "none" | "default" | "unreadable";
  /** Whether the Hub's credentials are read only once the test releases them. */
  identitiesHeld?: boolean;
} = {}) => {
  server.use(
    rest.get(hub`/identities`, async (_req, res, ctx) => {
      if (identitiesHeld) {
        await new Promise<void>((resolve) => (releaseIdentities = resolve));
      }
      return credentials === "unreadable"
        ? res(ctx.status(403))
        : res(
            ctx.json([
              { id: 7, name: "Read only", kind: "source", default: false },
              ...(credentials === "default"
                ? [{ id: 8, name: "Pusher", kind: "source", default: true }]
                : []),
            ])
          );
    }),
    rest.get(hub`/applications`, async (_req, res, ctx) => {
      if (applications === "failing") return res(ctx.status(500));
      if (applications === pending) {
        await new Promise<void>((resolve) => (releaseApplications = resolve));
        return res(ctx.status(503));
      }
      return res(
        ctx.json([
          {
            id: 1,
            name: "Customer Management",
            ...(repository && {
              repository: {
                kind: "git",
                url: "https://git.example.com/customers.git",
                ...(sourceBranch != null && { branch: sourceBranch }),
              },
            }),
            identities:
              credentials === "linked"
                ? [{ id: 9, name: "Customers push", role: "source" }]
                : [],
          },
        ])
      );
    })
  );
  stubAgentic(server, {
    skillCollections: collectionsResolver,
    agents: agentsResolver,
    models,
  });
  if (skillsResolver === pending) stubAgenticPending(server, "skills");
  else stubAgentic(server, { skills: skillsResolver });
  // The created run, as the API answers it.
  return recordAgenticWrites(server, "agentTestRuns", {
    start: (request) => ({
      id: "9004",
      name: "Test run #4",
      agent: { id: request.agentId, name: "" },
      application: { id: request.applicationId, name: "" },
      task: request.task,
      phase: "Running" as const,
      startedAt: "2026-11-24T10:00:00Z",
    }),
  }).start;
};

const renderModal = (target: AgentTestTarget | null) => {
  const notifications = createMockNotifications();
  const onClose = jest.fn();
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, cacheTime: 1000 } },
  });
  const view = render(
    <QueryClientProvider client={queryClient}>
      <NotificationsContext.Provider value={notifications}>
        <AgentTestModal target={target} onClose={onClose} />
      </NotificationsContext.Provider>
    </QueryClientProvider>
  );
  return { ...view, notifications, onClose, queryClient };
};

const taskField = () => screen.getByRole("textbox", { name: /Task/ });
const startButton = () =>
  screen.getByRole("button", { name: "Start test run" });
const addedSkillsInput = () =>
  screen.getByRole("combobox", { name: "Added skills" });
const applicationInput = () =>
  screen.getByRole("combobox", { name: "Application" });
const optionNamed = (name: string) =>
  within(screen.getByRole("listbox")).getByText(name, { exact: true });

/** Waits until the skills (and collections) are in the picker. */
const waitForSkills = () =>
  waitFor(() => expect(addedSkillsInput()).toBeEnabled());

const pickApplication = async () => {
  // The picker is disabled until the applications are in.
  await waitFor(() => expect(applicationInput()).toBeEnabled());
  await userEvent.type(applicationInput(), "Customer");
  await userEvent.click(
    await screen.findByRole("option", { name: "Customer Management" })
  );
};

const fillRequired = async () => {
  await pickApplication();
  await userEvent.type(taskField(), "Run the unit tests");
};

describe("AgentTestModal", () => {
  it("does not carry the previous Agent's input over", async () => {
    serve();
    const { rerender } = renderModal({ agent: makeAgent("1", "Build") });
    await userEvent.type(taskField(), "Task for build validator");
    expect(taskField()).toHaveValue("Task for build validator");

    // switching Agents while open
    rerender(
      <AgentTestModal target={{ agent: testRunner }} onClose={jest.fn()} />
    );
    expect(taskField()).toHaveValue("");

    // closing and re-opening for the same Agent
    await userEvent.type(taskField(), "Another task");
    rerender(<AgentTestModal target={null} onClose={jest.fn()} />);
    rerender(
      <AgentTestModal target={{ agent: testRunner }} onClose={jest.fn()} />
    );
    expect(taskField()).toHaveValue("");
    expect(startButton()).toBeDisabled();
  });

  it("names each typeahead input after its field, not the default Type to filter", async () => {
    serve();
    renderModal({ skill: springBoot });
    for (const name of ["Agent", "Application"]) {
      const input = screen.getByRole("combobox", { name });
      // The field label points at the input, so clicking it focuses it.
      expect(
        document.querySelector(`label[for="${input.id}"]`)
      ).toHaveTextContent(name);
    }
    expect(
      screen.queryByRole("combobox", { name: "Type to filter" })
    ).toBeNull();
  });

  it("names each open select menu after its field, not the form field name", async () => {
    serve();
    renderModal({ skill: springBoot });
    for (const name of ["Agent", "Application"]) {
      const input = screen.getByRole("combobox", { name });
      await waitFor(() => expect(input).toBeEnabled());
      await userEvent.click(input);
      // PatternFly puts the select's name on its menu, around the listbox.
      const listbox = await screen.findByRole("listbox");
      expect(listbox.closest(".pf-v6-c-menu")).toBe(
        screen
          .getAllByLabelText(name)
          .find((element) => element.contains(listbox))
      );
      await userEvent.keyboard("{Escape}");
    }
    expect(screen.queryByLabelText("agentId")).toBeNull();
    expect(screen.queryByLabelText("applicationId")).toBeNull();
  });

  it("names the agent in the description and links the toast to the new run", async () => {
    const requests = serve();
    const { notifications } = renderModal({ agent: codeMigrator });
    // The dialog is named by its title and described by its description.
    const dialog = screen.getByRole("dialog", { name: "Test agent" });
    expect(dialog).toHaveAccessibleDescription(
      "Runs Code Migrator once on one application and pushes its commits to the target branch."
    );
    expect(
      screen.getByText(
        "Runs Code Migrator once on one application and pushes its commits to the target branch."
      )
    ).toBeVisible();

    await fillRequired();
    await userEvent.click(startButton());
    await waitFor(() =>
      expect(notifications.pushNotification).toHaveBeenCalled()
    );
    // No added skills: the field is left out of the request. The model is
    // the agent's own: an agent with several runs only on the one named.
    expect(requests).toEqual([
      {
        agentId: "2",
        modelId: "1",
        applicationId: 1,
        task: "Run the unit tests",
        targetBranch: freshBranch,
      },
    ]);
    const { title, message, variant } =
      notifications.pushNotification.mock.calls[0][0];
    expect(title).toBe("Test run #4 queued");
    expect(variant).toBe("success");
    renderPlain(<MemoryRouter>{message}</MemoryRouter>);
    expect(screen.getByRole("link", { name: "View test run" })).toHaveAttribute(
      "href",
      "/agents/2/test-runs/9004"
    );
  });

  describe("the target branch", () => {
    const branchField = () =>
      screen.getByRole("textbox", { name: /Target branch/ });

    it("proposes a fresh branch, says what it is for, and sends the one typed", async () => {
      const requests = serve();
      renderModal({ agent: testRunner });
      expect((branchField() as HTMLInputElement).value).toMatch(
        /^konveyor\/migration-\d+$/
      );
      expect(branchField()).toHaveAccessibleDescription(
        "The Git branch the run pushes its commits to. Pick one that is not the repository's default or source branch."
      );

      await fillRequired();
      await userEvent.clear(branchField());
      await userEvent.type(branchField(), "  test/spring-3  ");
      await userEvent.click(startButton());
      await waitFor(() => expect(requests).toHaveLength(1));
      expect(requests[0]).toMatchObject({ targetBranch: "test/spring-3" });
    });

    it("cannot start without a branch", async () => {
      serve();
      renderModal({ agent: testRunner });
      await fillRequired();
      await userEvent.clear(branchField());
      expect(
        await screen.findByText("A target branch is required.")
      ).toBeInTheDocument();
      expect(startButton()).toBeDisabled();
    });

    it("cannot start on a name Git refuses", async () => {
      serve();
      renderModal({ agent: testRunner });
      await fillRequired();
      await userEvent.clear(branchField());
      await userEvent.type(branchField(), "release..1");
      expect(branchField()).toHaveAccessibleDescription(
        /^Enter a valid Git branch name\./
      );
      expect(startButton()).toBeDisabled();

      // A rule the message names: no part can be a lone "@".
      await userEvent.clear(branchField());
      await userEvent.type(branchField(), "release/@");
      expect(branchField()).toHaveAccessibleDescription(
        /No part between slashes can be "@"/
      );
      expect(startButton()).toBeDisabled();
    });

    it("cannot start on the application's source branch", async () => {
      serve({ sourceBranch: "main" });
      renderModal({ agent: testRunner });
      await fillRequired();
      await userEvent.clear(branchField());
      await userEvent.type(branchField(), "main");
      expect(
        await screen.findByText(
          "This is the source branch of Customer Management. Enter another branch."
        )
      ).toBeInTheDocument();
      expect(startButton()).toBeDisabled();
    });
  });

  it("offers added skills after Task, with how agents use each one", async () => {
    serve();
    renderModal({ agent: testRunner });
    await waitForSkills();

    // From an agent there is no Agent field; Added skills comes last.
    expect(screen.queryByRole("combobox", { name: "Agent" })).toBeNull();
    const fields = [applicationInput(), taskField(), addedSkillsInput()];
    fields
      .slice(1)
      .forEach((field, index) =>
        expect(
          fields[index].compareDocumentPosition(field) &
            Node.DOCUMENT_POSITION_FOLLOWING
        ).toBeTruthy()
      );
    expect(addedSkillsInput()).toHaveAccessibleDescription(
      "Added to the agent's own skills for this test run only. The agent is not changed."
    );

    await userEvent.click(addedSkillsInput());
    const options = within(screen.getByRole("listbox")).getAllByRole(
      "menuitem"
    );
    expect(options.map((option) => option.textContent?.trim())).toEqual([
      "Corporate coding standardsAlways followed",
      "Incremental transformation workflowAlways followed",
      "Quarkus best practicesAvailable when needed",
      "Spring Boot 3 upgradeAvailable when needed · Jakarta namespace and Java 17.",
    ]);
  });

  it("shows the agent's own skills as already included, never selectable", async () => {
    const requests = serve();
    renderModal({ agent: codeMigrator });
    await waitForSkills();
    await userEvent.click(addedSkillsInput());

    const direct = optionNamed("Incremental transformation workflow").closest(
      "li"
    ) as HTMLElement;
    expect(direct).toHaveTextContent(
      "Already included: the agent has this skill"
    );
    expect(within(direct).getByRole("checkbox")).toHaveAttribute(
      "aria-disabled",
      "true"
    );
    // The menuitem itself, not only its checkbox, is announced as disabled.
    expect(direct).toHaveAttribute("role", "menuitem");
    expect(direct).toHaveAttribute("aria-disabled", "true");
    const viaCollection = optionNamed("Quarkus best practices").closest(
      "li"
    ) as HTMLElement;
    expect(viaCollection).toHaveTextContent(
      "Already included: in skill collection Java modernization foundation"
    );

    await userEvent.click(optionNamed("Incremental transformation workflow"));
    await userEvent.click(optionNamed("Spring Boot 3 upgrade"));
    await userEvent.click(optionNamed("Corporate coding standards"));
    expect(
      screen.queryByRole("button", {
        name: "Remove Incremental transformation workflow",
      })
    ).toBeNull();
    expect(
      screen.getByRole("button", { name: "Remove Spring Boot 3 upgrade" })
    ).toBeInTheDocument();

    await userEvent.keyboard("{Escape}");
    await fillRequired();
    await userEvent.click(startButton());
    await waitFor(() => expect(requests).toHaveLength(1));
    expect(requests[0]).toEqual({
      agentId: "2",
      modelId: "1",
      applicationId: 1,
      task: "Run the unit tests",
      targetBranch: freshBranch,
      addedSkills: [{ id: "1" }, { id: "2" }],
    });
  });

  it("falls back to the agent's own skills when collections fail to load", async () => {
    serve({ collectionsResolver: failing });
    renderModal({ agent: codeMigrator });
    await waitForSkills();
    expect(
      screen.getByText(
        "Skill collections could not be loaded, so skills the agent gets from them are not marked as included."
      )
    ).toBeInTheDocument();
    await userEvent.click(addedSkillsInput());
    expect(
      optionNamed("Incremental transformation workflow").closest("li")
    ).toHaveTextContent("Already included: the agent has this skill");
    expect(
      optionNamed("Quarkus best practices").closest("li")
    ).not.toHaveTextContent("Already included");
  });

  it("disables the picker while the skills load", async () => {
    serve({ skillsResolver: pending });
    renderModal({ agent: testRunner });
    expect(addedSkillsInput()).toBeDisabled();
    expect(screen.getByText("Loading skills.")).toBeInTheDocument();
  });

  it("still starts the test without added skills when skills fail to load", async () => {
    const requests = serve({ skillsResolver: failing });
    renderModal({ agent: testRunner });
    expect(
      await screen.findByText(
        "Skills could not be loaded. You can still start the test without added skills."
      )
    ).toBeInTheDocument();
    expect(addedSkillsInput()).toBeDisabled();

    await fillRequired();
    await userEvent.click(startButton());
    await waitFor(() => expect(requests).toHaveLength(1));
    expect(requests[0]).not.toHaveProperty("addedSkills");
  });

  it("disables the application picker and says so while the applications load", async () => {
    serve({ applications: pending });
    renderModal({ agent: testRunner });
    expect(applicationInput()).toBeDisabled();
    expect(applicationInput()).toHaveAccessibleDescription(
      "Loading applications."
    );
  });

  it("says when the applications cannot be loaded, and cannot start", async () => {
    serve({ applications: "failing" });
    renderModal({ agent: testRunner });
    expect(
      await screen.findByText(
        "Applications could not be loaded. Try again later."
      )
    ).toBeInTheDocument();
    expect(applicationInput()).toBeDisabled();
    // PatternFly adds the error status for screen readers.
    expect(applicationInput()).toHaveAccessibleDescription(
      /^Applications could not be loaded\. Try again later\./
    );
    await userEvent.type(taskField(), "Run the unit tests");
    expect(startButton()).toBeDisabled();
  });

  it("has no Added skills where a test run cannot take them, and sends none", async () => {
    withCapabilities({ agentTestRunAddedSkills: false });
    const requests = serve();
    const { queryClient } = renderModal({ agent: testRunner });
    await waitFor(() => expect(applicationInput()).toBeEnabled());
    expect(screen.queryByRole("combobox", { name: "Added skills" })).toBeNull();
    expect(screen.queryByText("Added skills")).toBeNull();

    await fillRequired();
    await userEvent.click(startButton());
    await waitFor(() => expect(requests).toHaveLength(1));
    expect(requests[0]).toEqual({
      agentId: "4",
      modelId: "1",
      applicationId: 1,
      task: "Run the unit tests",
      targetBranch: freshBranch,
    });
    // The skills list is never read. (The skill collections read reads the
    // skills too, to name their members, so counting requests cannot tell.)
    expect(queryClient.getQueryState(agenticKeys.list("skills"))).toMatchObject(
      { dataUpdateCount: 0, errorUpdateCount: 0, fetchStatus: "idle" }
    );
  });

  it("says so when no skills exist", async () => {
    serve({ skillsResolver: [] });
    renderModal({ agent: testRunner });
    expect(
      await screen.findByText(
        "No skills exist yet. The test runs with the agent's own skills."
      )
    ).toBeInTheDocument();
    expect(addedSkillsInput()).toBeDisabled();
  });

  describe("from a skill", () => {
    it("asks for the agent first and preselects the skill", async () => {
      const requests = serve();
      const { notifications } = renderModal({ skill: springBoot });
      expect(
        screen.getByText(
          "Runs an agent once on one application with Spring Boot 3 upgrade added to its skills, and pushes its commits to the target branch."
        )
      ).toBeVisible();
      const labels = Array.from(
        document.querySelectorAll("#agent-test-form .pf-v6-c-form__label-text")
      ).map((label) => label.textContent);
      expect(labels).toEqual([
        "Agent",
        "Application",
        "Task",
        "Target branch",
        "Added skills",
      ]);
      expect(
        screen.getByRole("button", { name: "Remove Spring Boot 3 upgrade" })
      ).toBeInTheDocument();

      await fillRequired();
      // Agent is required.
      expect(startButton()).toBeDisabled();
      const agentInput = screen.getByRole("combobox", { name: "Agent" });
      await waitFor(() => expect(agentInput).toBeEnabled());
      await userEvent.click(agentInput);
      await userEvent.click(
        await screen.findByRole("option", { name: "Test Runner" })
      );
      await userEvent.click(startButton());

      await waitFor(() =>
        expect(notifications.pushNotification).toHaveBeenCalled()
      );
      expect(requests).toEqual([
        {
          agentId: "4",
          modelId: "1",
          applicationId: 1,
          task: "Run the unit tests",
          targetBranch: freshBranch,
          addedSkills: [{ id: "1" }],
        },
      ]);
      const { title, message } =
        notifications.pushNotification.mock.calls[0][0];
      expect(title).toBe("Test run #4 queued");
      renderPlain(<MemoryRouter>{message}</MemoryRouter>);
      expect(
        screen.getByRole("link", { name: "View test run" })
      ).toHaveAttribute("href", "/agents/4/test-runs/9004");
    });

    it("hides the skill while the chosen agent has it, and keeps it for another agent", async () => {
      const requests = serve();
      renderModal({ skill: skills[3] });
      const chip = () =>
        screen.queryByRole("button", { name: "Remove Quarkus best practices" });
      expect(chip()).toBeInTheDocument();

      const agentInput = screen.getByRole("combobox", { name: "Agent" });
      await waitFor(() => expect(agentInput).toBeEnabled());
      await waitForSkills();
      await userEvent.click(agentInput);
      expect(
        await screen.findByRole("option", { name: /Code Migrator/ })
      ).toHaveTextContent("Already includes Quarkus best practices");
      expect(
        screen.getByRole("option", { name: /Test Runner/ })
      ).not.toHaveTextContent("Already includes");
      await userEvent.click(
        screen.getByRole("option", { name: /Code Migrator/ })
      );

      await waitFor(() => expect(chip()).toBeNull());
      expect(
        screen.getByText(
          "Code Migrator already includes Quarkus best practices, so it is not added to this test run."
        )
      ).toBeInTheDocument();
      expect(
        screen.getByText(
          "Runs Code Migrator once on one application and pushes its commits to the target branch."
        )
      ).toBeInTheDocument();
      await userEvent.click(addedSkillsInput());
      expect(
        optionNamed("Quarkus best practices").closest("li")
      ).toHaveTextContent(
        "Already included: in skill collection Java modernization foundation"
      );
      await userEvent.keyboard("{Escape}");

      // Another agent that lacks it: the skill is back and is sent.
      await userEvent.clear(agentInput);
      await userEvent.click(agentInput);
      await userEvent.click(
        await screen.findByRole("option", { name: /Test Runner/ })
      );
      expect(chip()).toBeInTheDocument();
      await fillRequired();
      await userEvent.click(startButton());
      await waitFor(() => expect(requests).toHaveLength(1));
      expect(requests[0]).toMatchObject({
        agentId: "4",
        modelId: "1",
        addedSkills: [{ id: "4" }],
      });
    });

    it("keeps the skill and sends it when the other skills fail to load", async () => {
      const requests = serve({ skillsResolver: failing });
      renderModal({ skill: springBoot });
      expect(
        await screen.findByText(
          "Other skills could not be loaded. The test runs with Spring Boot 3 upgrade added."
        )
      ).toBeInTheDocument();
      expect(addedSkillsInput()).toBeDisabled();
      expect(
        screen.getByRole("button", { name: "Remove Spring Boot 3 upgrade" })
      ).toBeInTheDocument();

      const agentInput = screen.getByRole("combobox", { name: "Agent" });
      await waitFor(() => expect(agentInput).toBeEnabled());
      await userEvent.click(agentInput);
      await userEvent.click(
        await screen.findByRole("option", { name: /Test Runner/ })
      );
      await fillRequired();
      await userEvent.click(startButton());
      await waitFor(() => expect(requests).toHaveLength(1));
      expect(requests[0]).toMatchObject({
        agentId: "4",
        modelId: "1",
        addedSkills: [{ id: "1" }],
      });
    });

    it("cannot start when the agents fail to load", async () => {
      serve({ agentsResolver: failing });
      renderModal({ skill: springBoot });
      expect(
        await screen.findByText("Agents could not be loaded. Try again later.")
      ).toBeInTheDocument();
      expect(screen.getByRole("combobox", { name: "Agent" })).toBeDisabled();
      await fillRequired();
      expect(startButton()).toBeDisabled();
    });

    it("sends no added skill where a test run cannot take them", async () => {
      withCapabilities({ agentTestRunAddedSkills: false });
      const requests = serve();
      renderModal({ skill: springBoot });
      expect(
        screen.queryByRole("combobox", { name: "Added skills" })
      ).toBeNull();

      const agentInput = screen.getByRole("combobox", { name: "Agent" });
      await waitFor(() => expect(agentInput).toBeEnabled());
      await userEvent.click(agentInput);
      await userEvent.click(
        await screen.findByRole("option", { name: /Test Runner/ })
      );
      await fillRequired();
      await userEvent.click(startButton());
      await waitFor(() => expect(requests).toHaveLength(1));
      expect(requests[0]).toEqual({
        agentId: "4",
        modelId: "1",
        applicationId: 1,
        task: "Run the unit tests",
        targetBranch: freshBranch,
      });
    });
  });

  describe("reading the models", () => {
    const serveCounting = () => {
      const modelReads = jest.fn(() => [organizationDefault]);
      serve();
      stubAgentic(server, { models: modelReads });
      return modelReads;
    };

    it("does not read them for an agent that has a model", async () => {
      const modelReads = serveCounting();
      renderModal({ agent: testRunner });
      await waitFor(() => expect(addedSkillsInput()).toBeEnabled());

      expect(modelReads).not.toHaveBeenCalled();
    });

    it("does not read them without the default model capability", async () => {
      withCapabilities({ defaultModel: false });
      const modelReads = serveCounting();
      renderModal({ agent: modelless });
      await waitFor(() => expect(addedSkillsInput()).toBeEnabled());

      expect(modelReads).not.toHaveBeenCalled();
    });

    it("reads them for an agent with no model, to find the default", async () => {
      const modelReads = serveCounting();
      renderModal({ agent: modelless });

      await waitFor(() => expect(modelReads).toHaveBeenCalled());
    });
  });

  describe("an agent with no model", () => {
    const noModelAlert = () =>
      screen.queryByRole("heading", { name: /Bare agent has no model/ });

    it("cannot start without a default model, and says why", async () => {
      withCapabilities({ defaultModel: false });
      serve();
      renderModal({ agent: modelless });
      expect(noModelAlert()).toBeInTheDocument();
      expect(
        screen.getByText(
          "A test run needs a model. Edit the agent to choose one."
        )
      ).toBeInTheDocument();
      await fillRequired();
      expect(startButton()).toBeDisabled();
    });

    it("asks a Hub administrator for a model when Konveyor manages the agent", async () => {
      withCapabilities({ defaultModel: false });
      serve();
      // The Agents the controller ships: Edit is off for everyone.
      renderModal({ agent: { ...modelless, operatorManaged: true } });
      expect(noModelAlert()).toBeInTheDocument();
      expect(
        screen.getByText(
          "A test run needs a model. Ask a Hub administrator to set one for this agent."
        )
      ).toBeInTheDocument();
      expect(screen.queryByText(/Edit the agent/)).toBeNull();
      await fillRequired();
      expect(startButton()).toBeDisabled();
    });

    it("asks a Hub administrator for a model when the user cannot edit agents", async () => {
      withCapabilities({ defaultModel: false });
      mockGrantedScopes.all = false;
      mockGrantedScopes.scopes = [
        "agentic.agents:get",
        "agentic.agentruns:post",
      ];
      serve();
      renderModal({ agent: modelless });
      expect(noModelAlert()).toBeInTheDocument();
      expect(
        screen.getByText(
          "A test run needs a model. Ask a Hub administrator to set one for this agent."
        )
      ).toBeInTheDocument();
      expect(screen.queryByText(/Edit the agent/)).toBeNull();
    });

    it("asks a Hub administrator for a default model where one applies", async () => {
      serve({
        models: [{ ...organizationDefault, isOrganizationDefault: false }],
      });
      renderModal({ agent: { ...modelless, operatorManaged: true } });
      await waitFor(() => expect(noModelAlert()).toBeInTheDocument());
      expect(
        screen.getByText(
          "A test run needs a model. Ask a Hub administrator to set a default model."
        )
      ).toBeInTheDocument();
      expect(screen.queryByText(/Edit the agent/)).toBeNull();
    });

    it("cannot start while no organization default is set", async () => {
      serve({
        models: [{ ...organizationDefault, isOrganizationDefault: false }],
      });
      renderModal({ agent: modelless });
      await waitFor(() => expect(noModelAlert()).toBeInTheDocument());
      await fillRequired();
      expect(startButton()).toBeDisabled();
    });

    it("starts on the organization default", async () => {
      const requests = serve();
      renderModal({ agent: modelless });
      await fillRequired();
      await waitFor(() => expect(startButton()).toBeEnabled());
      await userEvent.click(startButton());
      await waitFor(() => expect(requests).toHaveLength(1));
      expect(requests[0]).toEqual({
        agentId: "5",
        applicationId: 1,
        task: "Run the unit tests",
        targetBranch: freshBranch,
      });
      expect(noModelAlert()).toBeNull();
    });
  });

  describe("an application a run cannot use", () => {
    const blockReason = () =>
      screen.queryByText(
        /has no source credential to push with|has no source repository/
      );

    it.each([
      [
        "no source credential",
        { credentials: "none" as const },
        "The application has no source credential to push with. Attach a Source Control credential that can push to its repository, or set one as the default.",
      ],
      [
        "no repository",
        { repository: false },
        "The application has no source repository.",
      ],
    ])(
      "holds Start with the Run migration plan dialog's reason: %s",
      async (_name, options, reason) => {
        const requests = serve(options);
        renderModal({ agent: testRunner });
        await fillRequired();
        expect(await screen.findByText(reason)).toBeInTheDocument();
        expect(applicationInput()).toHaveAccessibleDescription(
          expect.stringContaining(reason)
        );
        expect(startButton()).toBeDisabled();
        expect(requests).toHaveLength(0);
      }
    );

    it("holds Start until the Hub's credentials are read", async () => {
      // Started before then, a run of an application with no credential
      // would fail at the harness's clone or write check.
      serve({ credentials: "none", identitiesHeld: true });
      renderModal({ agent: testRunner });
      await fillRequired();
      // Long enough for the form's own checks to settle.
      await act(() => new Promise((resolve) => setTimeout(resolve, 300)));
      expect(startButton()).toBeDisabled();
      expect(blockReason()).toBeNull();

      releaseIdentities();
      expect(
        await screen.findByText(/has no source credential to push with/)
      ).toBeInTheDocument();
      expect(startButton()).toBeDisabled();
    });

    it("starts with a default source credential on the Hub", async () => {
      serve({ credentials: "default" });
      renderModal({ agent: testRunner });
      await fillRequired();
      await waitFor(() => expect(startButton()).toBeEnabled());
      expect(blockReason()).toBeNull();
    });

    it("starts when the Hub's credentials cannot be read, as the run dialog does", async () => {
      serve({ credentials: "unreadable" });
      renderModal({ agent: testRunner });
      await fillRequired();
      await waitFor(() => expect(startButton()).toBeEnabled());
      expect(blockReason()).toBeNull();
    });
  });

  describe("an agent that is not ready", () => {
    const reason = 'Gateway "aws-bedrock" is not Ready';
    const notReady = makeAgent("4", "Test Runner", {
      readiness: { ready: false, message: reason },
    });

    it("cannot start, and says why with the controller's reason", async () => {
      const requests = serve();
      renderModal({ agent: notReady });
      expect(
        screen.getByRole("heading", { name: /Test Runner is not ready/ })
      ).toBeInTheDocument();
      expect(
        screen.getByText(
          "A test run would wait without starting until the agent is ready."
        )
      ).toBeInTheDocument();
      expect(screen.getByText(reason)).toBeInTheDocument();
      await fillRequired();
      expect(startButton()).toBeDisabled();
      expect(requests).toHaveLength(0);
    });

    it("starts once the agent is ready", async () => {
      serve();
      renderModal({ agent: { ...notReady, readiness: { ready: true } } });
      await fillRequired();
      await waitFor(() => expect(startButton()).toBeEnabled());
      expect(
        screen.queryByRole("heading", { name: /Test Runner is not ready/ })
      ).toBeNull();
    });
  });
});
