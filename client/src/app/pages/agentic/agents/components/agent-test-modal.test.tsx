import { render as renderPlain } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw/http";
import { MemoryRouter } from "react-router";

import {
  Agent,
  AgentParameter,
  ModelProjection,
  Skill,
  SkillCollection,
} from "@app/agentic";
import { hub } from "@app/api/rest";
import { NotificationsContext } from "@app/components/NotificationsContext";
import {
  AgenticFixtures,
  agenticError,
  recordAgenticWrites,
  stubAgentic,
} from "@app/test-config/agentic-stubs";
import {
  withCapabilities,
  withoutCapabilities,
} from "@app/test-config/capabilities";
import {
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

jest.mock("@app/auth", () => ({
  ...jest.requireActual("@app/auth"),
  useHasSomeScopes: () => true,
}));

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
const organizationDefault: ModelProjection = {
  id: "1",
  name: "Model",
  provider: { id: "1", name: "Provider" },
  model: "model-id",
  verificationStatus: "verified",
  isOrganizationDefault: true,
};

const serve = ({
  agents = [codeMigrator, testRunner],
  models = [organizationDefault],
  applications = "served",
  hasRepository = true,
  hasCredential = true,
}: {
  agents?: AgenticFixtures["agents"];
  models?: AgenticFixtures["models"];
  applications?: "served" | "none" | "failing";
  /** Whether the application has a source repository. */
  hasRepository?: boolean;
  /** Whether it has a source credential, to push with. */
  hasCredential?: boolean;
} = {}) => {
  const application = {
    id: 1,
    name: "Customer Management",
    ...(hasRepository && {
      repository: {
        kind: "git",
        url: "https://git.example.com/customers.git",
        branch: "main",
      },
    }),
    identities: hasCredential
      ? [{ id: 9, name: "Customers push", role: "source" }]
      : [],
  };
  server.use(
    http.get(hub`/identities`, () => HttpResponse.json([])),
    http.get(hub`/applications`, () =>
      applications === "failing"
        ? new HttpResponse(null, { status: 500 })
        : HttpResponse.json(applications === "none" ? [] : [application])
    )
  );
  stubAgentic(server, {
    skills,
    skillCollections: collections,
    agents,
    models,
  });
  // The created run, as the API answers it.
  return recordAgenticWrites(server, "agentTestRuns", {
    start: (request) => ({
      id: "9004",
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
  const modal = (shown: AgentTestTarget | null) => (
    <MemoryRouter>
      <NotificationsContext.Provider value={notifications}>
        <AgentTestModal target={shown} onClose={onClose} />
      </NotificationsContext.Provider>
    </MemoryRouter>
  );
  const view = render(modal(target));
  /** Gives the same dialog another target, or closes it. */
  const show = (next: AgentTestTarget | null) => view.rerender(modal(next));
  return { show, notifications, onClose };
};

const taskField = () => screen.getByRole("textbox", { name: /Task/ });
const startButton = () =>
  screen.getByRole("button", { name: "Start test run" });
const addedSkillsInput = () =>
  screen.getByRole("combobox", { name: "Added skills" });
const branchField = () =>
  screen.getByRole("textbox", { name: /Target branch/ });

const pick = async (field: string, option: string | RegExp) => {
  const input = screen.getByRole("combobox", { name: field });
  // Disabled until its options are read.
  await waitFor(() => expect(input).toBeEnabled());
  await userEvent.click(input);
  await userEvent.click(await screen.findByRole("option", { name: option }));
};

const fillRequired = async () => {
  await pick("Application", "Customer Management");
  await userEvent.type(taskField(), "Run the unit tests");
};

describe("AgentTestModal", () => {
  // Without `agentTestRunNoPush`, a test run pushes to a target branch.
  beforeEach(() => withCapabilities({ agentTestRunNoPush: false }));

  it("starts the test run, and links to it", async () => {
    const requests = serve();
    const { notifications, onClose } = renderModal({ agent: codeMigrator });
    expect(
      screen.getByRole("dialog", { name: "Test Code Migrator" })
    ).toBeInTheDocument();
    // A new branch is proposed on every opening.
    expect(branchField()).toHaveDisplayValue(/^konveyor\/migration-\d+$/);
    await fillRequired();
    await userEvent.clear(branchField());
    await userEvent.type(branchField(), "  test/spring-3  ");
    await userEvent.click(startButton());
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(requests).toEqual([
      {
        agentId: "2",
        modelId: "1",
        applicationId: 1,
        task: "Run the unit tests",
        targetBranch: "test/spring-3",
      },
    ]);
    const { title, message } = notifications.pushNotification.mock.calls[0][0];
    expect(title).toBe("Test run 9004 queued");
    renderPlain(<MemoryRouter>{message}</MemoryRouter>);
    expect(screen.getByRole("link", { name: "View test run" })).toHaveAttribute(
      "href",
      "/agents/2/test-runs/9004"
    );
  });

  it("does not carry the previous agent's input over", async () => {
    serve();
    const { show } = renderModal({ agent: codeMigrator });
    await userEvent.type(taskField(), "Task for Code Migrator");
    show({ agent: testRunner });
    expect(taskField()).toHaveValue("");
  });

  it("cannot be sent twice, and says why a start was refused", async () => {
    serve();
    let answer: (error: ReturnType<typeof agenticError>) => void = () => {};
    const { start } = recordAgenticWrites(server, "agentTestRuns", {
      start: () => new Promise((resolve) => (answer = resolve)),
    });
    const { notifications, onClose } = renderModal({ agent: testRunner });
    await fillRequired();
    const button = startButton();
    await userEvent.click(button);
    await waitFor(() => expect(start).toHaveLength(1));
    expect(button).toBeDisabled();

    answer(agenticError(500, "The Hub is out of disk space."));
    await waitFor(() =>
      expect(notifications.pushNotification).toHaveBeenCalledWith({
        title: "The Hub is out of disk space.",
        variant: "danger",
      })
    );
    // The dialog stays open with its input, to try again.
    expect(onClose).not.toHaveBeenCalled();
    expect(button).toBeEnabled();
  });

  it("cannot start without a branch, on one Git refuses or on the source branch", async () => {
    serve();
    renderModal({ agent: testRunner });
    await fillRequired();
    for (const [branch, reason] of [
      ["", /^A target branch is required\./],
      ["release..1", /^Enter a valid Git branch name\./],
      [
        "main",
        /^This is the source branch of Customer Management\. Enter another branch\./,
      ],
    ] as const) {
      await userEvent.clear(branchField());
      if (branch) await userEvent.type(branchField(), branch);
      await waitFor(() =>
        expect(branchField()).toHaveAccessibleDescription(reason)
      );
      expect(startButton()).toBeDisabled();
    }
  });

  it("asks for no branch where a test run pushes nothing", async () => {
    withCapabilities({ agentTestRunNoPush: true });
    const requests = serve();
    renderModal({ agent: testRunner });
    expect(screen.queryByRole("textbox", { name: /Target branch/ })).toBeNull();
    await fillRequired();
    await userEvent.click(startButton());
    await waitFor(() => expect(requests).toHaveLength(1));
    expect(requests[0]).not.toHaveProperty("targetBranch");
  });

  it("marks the agent's own skills as included, and sends only the others", async () => {
    const requests = serve();
    renderModal({ agent: codeMigrator });
    await waitFor(() => expect(addedSkillsInput()).toBeEnabled());
    await userEvent.click(addedSkillsInput());
    for (const [skill, reason] of [
      ["Incremental transformation workflow", "the agent has this skill"],
      [
        "Quarkus best practices",
        "in skill collection Java modernization foundation",
      ],
    ]) {
      const option = screen.getByRole("menuitem", { name: new RegExp(skill) });
      expect(option).toHaveTextContent(`Already included: ${reason}`);
      expect(option).toHaveAttribute("aria-disabled", "true");
    }
    await userEvent.click(
      within(screen.getByRole("menu")).getByText("Spring Boot 3 upgrade")
    );
    await userEvent.keyboard("{Escape}");
    await fillRequired();
    await userEvent.click(startButton());
    await waitFor(() => expect(requests).toHaveLength(1));
    expect(requests[0]).toMatchObject({ addedSkills: [{ id: "1" }] });
  });

  it("asks for the agent when opened from a skill, and sends that skill", async () => {
    const requests = serve();
    renderModal({ skill: skills[1] });
    expect(
      screen.getByRole("button", {
        name: "Remove Incremental transformation workflow",
      })
    ).toBeInTheDocument();
    await fillRequired();
    expect(startButton()).toBeDisabled();
    await userEvent.click(screen.getByRole("combobox", { name: "Agent" }));
    expect(
      await screen.findByRole("option", { name: /Code Migrator/ })
    ).toHaveTextContent("Already includes Incremental transformation workflow");
    await userEvent.click(screen.getByRole("option", { name: "Test Runner" }));
    await userEvent.click(startButton());
    await waitFor(() => expect(requests).toHaveLength(1));
    expect(requests[0]).toMatchObject({
      agentId: "4",
      addedSkills: [{ id: "3" }],
    });
  });

  describe("for an agent with parameters", () => {
    const version: AgentParameter = {
      name: "version",
      type: "string",
      description: "The Java version to move to.",
      required: true,
    };
    const optional = { description: "", defaultValue: "" };
    const versionField = () =>
      screen.getByRole("textbox", { name: /^version/ });

    it("asks for the required value, and sends what the fields show", async () => {
      const requests = serve();
      renderModal({
        agent: {
          ...testRunner,
          parameters: [
            version,
            { ...optional, name: "files", type: "number", defaultValue: "25" },
            { ...optional, name: "profile", type: "string", defaultValue: "x" },
            { ...optional, name: "dry_run", type: "boolean" },
            { ...optional, name: "strict", type: "boolean", required: true },
            { ...optional, name: "tests", type: "boolean", defaultValue: "T" },
          ],
        },
      });
      expect(versionField()).toHaveAccessibleDescription(
        "The Java version to move to."
      );
      expect(screen.getByRole("checkbox", { name: "tests" })).toBeChecked();
      await fillRequired();
      expect(startButton()).toBeDisabled();
      await userEvent.type(versionField(), "21");
      const files = screen.getByRole("spinbutton", { name: "files" });
      await userEvent.clear(files);
      await userEvent.type(files, "40");
      await userEvent.clear(screen.getByRole("textbox", { name: "profile" }));
      await waitFor(() => expect(startButton()).toBeEnabled());
      await userEvent.click(startButton());
      await waitFor(() => expect(requests).toHaveLength(1));
      // The controller gives a parameter that is left out its default.
      expect(requests[0].params).toEqual({
        version: "21",
        files: "40",
        profile: "",
        dry_run: "",
        strict: "false",
        tests: "T",
      });
    });

    it("shows the parameters of the agent picked for a skill", async () => {
      const withDefault = { ...version, required: false, defaultValue: "17" };
      serve({
        agents: [
          { ...codeMigrator, parameters: [withDefault] },
          { ...testRunner, parameters: [version] },
        ],
      });
      renderModal({ skill: skills[0] });
      await fillRequired();
      expect(screen.queryByRole("heading", { name: "Parameters" })).toBeNull();
      await pick("Agent", "Code Migrator");
      expect(versionField()).toHaveValue("17");
      await waitFor(() => expect(startButton()).toBeEnabled());
      await pick("Agent", "Test Runner");
      expect(versionField()).toHaveValue("");
      await waitFor(() => expect(startButton()).toBeDisabled());
    });
  });

  it("says there are no applications yet, in a disabled picker", async () => {
    serve({ applications: "none" });
    renderModal({ agent: testRunner });
    const input = screen.getByRole("combobox", { name: "Application" });
    await waitFor(() =>
      expect(input).toHaveAttribute("placeholder", "No applications yet")
    );
    expect(input).toBeDisabled();
  });

  it("says when the applications cannot be read, and cannot start", async () => {
    serve({ applications: "failing" });
    renderModal({ agent: testRunner });
    expect(
      await screen.findByText(
        "Applications could not be loaded. Try again later."
      )
    ).toBeInTheDocument();
    await userEvent.type(taskField(), "Run the unit tests");
    expect(startButton()).toBeDisabled();
  });

  it.each([
    [
      "no source credential",
      { hasCredential: false },
      "The application has no source credential to push with. Attach a Source Control credential that can push to its repository, or set one as the default.",
    ],
    [
      "no repository",
      { hasRepository: false },
      "The application has no source repository.",
    ],
  ])("cannot start on an application with %s", async (_what, has, reason) => {
    serve(has);
    renderModal({ agent: testRunner });
    await fillRequired();
    expect(await screen.findByText(reason)).toBeInTheDocument();
    expect(startButton()).toBeDisabled();
  });

  it.each([
    [
      "that is not ready",
      { readiness: { ready: false, message: 'Gateway "aws" is not Ready' } },
      /Test Runner is not ready/,
    ],
    [
      "with no model",
      { model: { id: "", name: "" } },
      /Test Runner has no model/,
    ],
  ])("cannot start an agent %s, and says so", async (_what, extra, title) => {
    // No default model for the agent that has none.
    serve({ models: [] });
    renderModal({ agent: { ...testRunner, ...extra } });
    expect(
      await screen.findByRole("heading", { name: title })
    ).toBeInTheDocument();
    await fillRequired();
    expect(startButton()).toBeDisabled();
  });

  it("asks which model an agent with no model runs on", async () => {
    const second = { ...organizationDefault, id: "2", name: "Other" };
    const requests = serve({ models: [organizationDefault, second] });
    const { onClose } = renderModal({
      agent: { ...testRunner, model: { id: "", name: "" } },
    });
    await fillRequired();
    const toggle = await screen.findByRole("button", {
      name: "Model: Model (Provider)",
    });
    await userEvent.click(toggle);
    // Escape closes the menu and not the dialog.
    await screen.findByRole("option", { name: /Other/ });
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("option")).toBeNull());
    expect(onClose).not.toHaveBeenCalled();
    await userEvent.click(toggle);
    await userEvent.click(await screen.findByRole("option", { name: /Other/ }));
    await userEvent.click(startButton());
    await waitFor(() => expect(requests).toHaveLength(1));
    expect(requests[0]).toMatchObject({ modelId: "2" });
  });

  it("asks for a model with every capability off", async () => {
    withoutCapabilities();
    const second = { ...organizationDefault, id: "2", name: "Other" };
    const requests = serve({ models: [organizationDefault, second] });
    renderModal({ agent: { ...testRunner, model: { id: "", name: "" } } });
    await fillRequired();
    // No default is served, so nothing is filled in.
    await userEvent.click(
      await screen.findByRole("button", { name: "Model: Select a model" })
    );
    expect(startButton()).toBeDisabled();
    await userEvent.click(await screen.findByRole("option", { name: /Other/ }));
    await userEvent.click(startButton());
    await waitFor(() => expect(requests).toHaveLength(1));
    expect(requests[0]).toMatchObject({ modelId: "2" });
  });
});
