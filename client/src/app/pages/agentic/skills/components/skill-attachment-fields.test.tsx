import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw/http";

import { Agent, Skill, SkillCollection, SkillRequest } from "@app/agentic";
import { NotificationsContext } from "@app/components/NotificationsContext";
import { agenticKeys } from "@app/queries/agentic";
import {
  agenticError,
  defaultReply,
  recordAgenticWrites,
  stubAgentic,
  stubAgenticError,
} from "@app/test-config/agentic-stubs";
import { withoutCapabilities } from "@app/test-config/capabilities";
import {
  createMockNotifications,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import { SkillModal } from "./skill-modal";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);

const mockGrantedScopes = { agents: true, collections: true };
jest.mock("@app/auth", () => {
  const scopes = jest.requireActual("@app/scopes");
  return {
    ...jest.requireActual("@app/auth"),
    useHasSomeScopes: (required: string[]) =>
      required === scopes.agenticAgentsWriteScopes
        ? mockGrantedScopes.agents
        : required === scopes.agenticSkillCollectionsWriteScopes
          ? mockGrantedScopes.collections
          : true,
  };
});

type User = ReturnType<typeof userEvent.setup>;

const skill: Skill = {
  id: "1",
  name: "Logging conventions",
  description: "Guidance.",
  sourceType: "inline",
  content: "# Logging",
  associations: [
    { scope: "agent", resource: { id: "4", name: "Planner" } },
    { scope: "agent", resource: { id: "2", name: "Code Migrator" } },
    { scope: "archetype", resource: { id: 1, name: "Spring Boot" } },
    { scope: "targetProfile", resource: { id: 11, name: "Quarkus 3.x" } },
  ],
};

const agents = [
  { id: "2", name: "Code Migrator", skills: [{ id: "1" }] },
  { id: "3", name: "Test Runner", skills: [] },
  { id: "4", name: "Planner", skills: [{ id: "1" }], operatorManaged: true },
  { id: "5", name: "Reviewer", skills: [], operatorManaged: true },
] as unknown as Agent[];

const other = { id: "7", name: "Containers" };
const collection = (
  id: string,
  name: string,
  fields: Partial<SkillCollection> = {}
): SkillCollection => ({
  id,
  name,
  description: "",
  skills: [other],
  ...fields,
});
const member = { id: skill.id, name: skill.name };

const collections = [
  collection("java", "Java foundation", { skills: [member, other] }),
  collection("only", "Only this skill", { skills: [member] }),
  collection("checks", "OpenShift checks"),
  collection("pack", "Konveyor pack", { operatorManaged: true }),
  collection("image", "Image pack", { image: "quay.io/org/skills:latest" }),
];

// The Payments application is in both archetypes.
const archetypes = [
  {
    id: 1,
    name: "Spring Boot",
    profiles: [{ id: 11, name: "Quarkus 3.x" }],
    applications: [{ id: 1 }, { id: 2 }],
  },
  {
    id: 2,
    name: "Java EE",
    profiles: [{ id: 32, name: "Quarkus 3.x" }],
    applications: [{ id: 2 }, { id: 3 }],
  },
];
const applications = [
  { id: 3, name: "Warehouse", archetypes: [{ id: 2, name: "Java EE" }] },
  {
    id: 2,
    name: "Payments",
    archetypes: [
      { id: 1, name: "Spring Boot" },
      { id: 2, name: "Java EE" },
    ],
  },
  { id: 1, name: "Billing", archetypes: [{ id: 1, name: "Spring Boot" }] },
];

const LABELS = [
  "Agents",
  "Skill collections",
  "Archetypes",
  "Target profiles",
  "Applications",
];

/** The paths read under the archetypes and applications routes. */
let hubReads: string[];

beforeEach(() => {
  mockGrantedScopes.agents = true;
  mockGrantedScopes.collections = true;
  hubReads = [];
  stubAgentic(server, {
    skills: [skill],
    skillCollections: collections,
    agents,
  });
  server.use(
    http.get("/hub/archetypes", ({ request }) => {
      hubReads.push(new URL(request.url).pathname);
      return HttpResponse.json(archetypes);
    }),
    http.get("/hub/applications", ({ request }) => {
      hubReads.push(new URL(request.url).pathname);
      return HttpResponse.json(applications);
    })
  );
});

const newQueryClient = () =>
  new QueryClient({ defaultOptions: { queries: { retry: false } } });

const renderModal = (current: Skill | null, queryClient = newQueryClient()) => {
  const { pushNotification, ...rest } = createMockNotifications();
  const onClose = jest.fn();
  const onCreated = jest.fn();
  render(
    <QueryClientProvider client={queryClient}>
      <NotificationsContext.Provider value={{ pushNotification, ...rest }}>
        <SkillModal
          isOpen
          formKey={1}
          skill={current}
          onClose={onClose}
          onCreated={onCreated}
        />
      </NotificationsContext.Provider>
    </QueryClientProvider>
  );
  return { pushNotification, onClose, onCreated };
};

/** Records the writes of every kind; only those given a reply succeed. */
const recordWrites = ({
  skills = {},
  agents = {},
  collections = {},
  hub = {},
}: {
  skills?: Parameters<typeof recordAgenticWrites<"skills">>[2];
  agents?: Parameters<typeof recordAgenticWrites<"agents">>[2];
  collections?: Parameters<typeof recordAgenticWrites<"skillCollections">>[2];
  hub?: Parameters<typeof recordAgenticWrites<"skillAssociations">>[2];
}) => ({
  skills: recordAgenticWrites(server, "skills", skills),
  agents: recordAgenticWrites(server, "agents", agents),
  collections: recordAgenticWrites(server, "skillCollections", collections),
  hub: recordAgenticWrites(server, "skillAssociations", hub),
});

const picker = (label: string) => screen.getByRole("combobox", { name: label });
const group = (label: string) =>
  within(picker(label).closest<HTMLElement>(".pf-v6-c-form__group")!);
const chips = (label: string) => {
  const list = group(label).queryByRole("list", { name: "Current selections" });
  return list == null
    ? []
    : within(list)
        .getAllByRole("listitem")
        .map((item) => item.textContent);
};
const option = (name: string) =>
  screen.findByRole("menuitem", { name: new RegExp(`^${name}`) });
const optionNames = () =>
  screen
    .getAllByRole("menuitem")
    .map((item) =>
      item.querySelector(".pf-v6-c-menu__item-text")?.textContent?.trim()
    );

/** Opens a picker, toggles the named options and closes it. */
const pick = async (user: User, label: string, ...names: string[]) => {
  await waitFor(() => expect(picker(label)).toBeEnabled());
  await user.click(picker(label));
  for (const name of names) {
    await user.click(within(await option(name)).getByRole("checkbox"));
  }
  await user.keyboard("{Escape}");
};

const submit = async (user: User) => {
  // Blur first: validation on blur briefly disables Save.
  await user.tab();
  const button = screen.getByRole("button", { name: /^(Save|Create)$/ });
  await waitFor(() => expect(button).toBeEnabled());
  // jsdom does not submit through the footer button's `form` attribute.
  fireEvent.submit(document.getElementById("skill-form")!);
};

const fillNewSkill = async (user: User) => {
  await user.type(screen.getByRole("textbox", { name: /^Name/ }), "New skill");
  await user.type(screen.getByRole("textbox", { name: /^Content/ }), "# Do");
};

const createdAs99 = (request: SkillRequest) =>
  ({ ...request, id: "99" }) as Skill;

describe("Skill form pickers", () => {
  it("on a Hub that serves no other attachment, shows agents and collections and reads nothing else", async () => {
    withoutCapabilities();
    const writes = recordWrites({
      agents: { update: defaultReply },
      skills: {},
    });
    const user = userEvent.setup();
    const { onClose } = renderModal(skill);

    expect(
      screen
        .getAllByRole("combobox")
        .map((input) => input.getAttribute("aria-label"))
    ).toEqual(LABELS.slice(0, 2));
    await pick(user, "Agents", "Test Runner");
    await submit(user);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(writes.agents.update.map(({ id }) => id)).toEqual(["3"]);
    expect(writes.hub.skill).toEqual([]);
    expect(hubReads).toEqual([]);
  });

  it("starts from what the skill is attached to, chips in name order", async () => {
    renderModal(skill);
    for (const label of LABELS) expect(picker(label)).toBeDisabled();

    await waitFor(() =>
      expect(chips("Skill collections")).toEqual([
        "Java foundation",
        "Only this skill",
      ])
    );
    expect(chips("Agents")).toEqual(["Code Migrator", "Planner"]);
    // Profile names repeat across archetypes, so each shows its archetype.
    await waitFor(() =>
      expect(chips("Target profiles")).toEqual(["Quarkus 3.x (Spring Boot)"])
    );
    expect(chips("Applications")).toEqual([]);
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  });

  it("lists applications from A to Z with their archetypes, found by an archetype's name", async () => {
    const user = userEvent.setup();
    renderModal(null);

    await waitFor(() => expect(picker("Applications")).toBeEnabled());
    await user.click(picker("Applications"));
    expect(await option("Payments")).toHaveTextContent("Spring Boot, Java EE");
    expect(optionNames()).toEqual(["Billing", "Payments", "Warehouse"]);
    await user.type(picker("Applications"), "java ee");
    await waitFor(() =>
      expect(optionNames()).toEqual(["Payments", "Warehouse"])
    );
  });

  it("counts the applications of the picked archetypes, each once", async () => {
    const user = userEvent.setup();
    renderModal(null);
    await pick(user, "Archetypes", "Spring Boot", "Java EE");
    expect(picker("Archetypes")).toHaveAccessibleDescription(
      "3 applications in these archetypes. Available in every stage when they are migrated."
    );
  });

  it("keeps a managed agent attached after Clear, and attaches no other", async () => {
    const user = userEvent.setup();
    renderModal(skill);
    await waitFor(() =>
      expect(picker("Agents")).toHaveAccessibleDescription(
        /Managed by Konveyor: Planner$/
      )
    );
    await user.click(
      group("Agents").getByRole("button", { name: "Clear input value" })
    );
    expect(chips("Agents")).toEqual(["Planner"]);

    await user.click(picker("Agents"));
    await user.click(within(await option("Reviewer")).getByText("Reviewer"));
    expect(chips("Agents")).toEqual(["Planner"]);
  });

  it("says why a skill cannot leave a collection, or join one from an image", async () => {
    const source = { skills: [member, other], controllerOwned: [skill.id] };
    stubAgentic(server, {
      skillCollections: [...collections, collection("git", "Git pack", source)],
    });
    renderModal(skill);
    await waitFor(() =>
      expect(picker("Skill collections")).toHaveAccessibleDescription(
        /The collection's source provides this skill: Git pack A skill collection needs at least one skill: Only this skill$/
      )
    );

    await userEvent.click(picker("Skill collections"));
    const fromImage = await option("Image pack");
    expect(fromImage).toHaveTextContent("Its skills come from an image");
    await userEvent.click(within(fromImage).getByText("Image pack"));
    expect(chips("Skill collections")).not.toContain("Image pack");
  });

  it.each([
    ["agents", "Agents", "Skill collections"],
    ["collections", "Skill collections", "Agents"],
  ] as const)(
    "without the right to edit %s, turns off only that picker",
    async (right, off, open) => {
      mockGrantedScopes[right] = false;
      renderModal(skill);

      await waitFor(() => expect(picker(open)).toBeEnabled());
      await waitFor(() =>
        expect(picker(off)).toHaveAccessibleDescription(
          /^You need permission to edit/
        )
      );
      expect(picker(off)).toBeDisabled();
    }
  );

  it("leaves attachments it could not read as they are", async () => {
    const writes = recordWrites({ skills: { update: defaultReply } });
    const user = userEvent.setup();
    const { onClose } = renderModal({ ...skill, associations: undefined });

    for (const label of LABELS.filter((it) => it !== "Skill collections")) {
      expect(picker(label)).toBeDisabled();
      expect(picker(label)).toHaveAccessibleDescription(
        "Attachments could not be loaded. Saving leaves them unchanged."
      );
    }
    await user.type(
      screen.getByRole("textbox", { name: "Description" }),
      " More."
    );
    await submit(user);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(writes.skills.update).toHaveLength(1);
    expect(writes.agents.update).toEqual([]);
    expect(writes.hub.skill).toEqual([]);
  });

  it("says which options could not be loaded, and keeps the other pickers", async () => {
    // A 403 is not retried.
    stubAgenticError(server, "agents", 403);
    stubAgenticError(server, "skillCollections", 403);
    renderModal(null);

    await waitFor(() =>
      expect(picker("Agents")).toHaveAccessibleDescription(
        /^Agents could not be loaded\. Saving leaves them unchanged\./
      )
    );
    await waitFor(() =>
      expect(picker("Skill collections")).toHaveAccessibleDescription(
        /^Skill collections could not be loaded\. Saving leaves them unchanged\./
      )
    );
    expect(picker("Agents")).toBeDisabled();
    expect(picker("Skill collections")).toBeDisabled();
    await waitFor(() => expect(picker("Archetypes")).toBeEnabled());
  });
});

/** The title and lines of the alerts about attachments that failed. */
const unsavedAlerts = () =>
  screen
    .queryAllByRole("heading", { name: /Not (at|de)tached/, level: 2 })
    .map((heading) => {
      const alert = heading.closest<HTMLElement>(".pf-v6-c-alert")!;
      return [
        heading.textContent?.replace("Warning alert:", ""),
        ...within(alert)
          .getAllByRole("listitem")
          .map((line) => line.textContent),
      ];
    });

describe("Skill form attachments save", () => {
  it("writes only what changed, and not the skill when it did not", async () => {
    const writes = recordWrites({
      agents: { update: defaultReply },
      collections: { update: defaultReply },
      hub: { skill: defaultReply },
    });
    const user = userEvent.setup();
    const { onClose, pushNotification } = renderModal(skill);

    await pick(user, "Agents", "Code Migrator");
    await pick(user, "Skill collections", "OpenShift checks");
    await pick(user, "Archetypes", "Spring Boot", "Java EE");
    await submit(user);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(writes.skills.update).toEqual([]);
    expect(writes.agents.update.map(({ id }) => id)).toEqual(["2"]);
    expect(writes.collections.update.map(({ id }) => id)).toEqual(["checks"]);
    expect(writes.hub.skill).toEqual([
      {
        skillId: "1",
        add: [{ scope: "archetype", resource: { id: 2 } }],
        remove: [{ scope: "archetype", resource: { id: 1 } }],
      },
    ]);
    expect(pushNotification).toHaveBeenCalledTimes(1);
    expect(pushNotification).toHaveBeenCalledWith({
      title: "Skill updated",
      variant: "success",
    });
  });

  it("detaches no agent the user did not touch, after an old list and a failed read", async () => {
    const writes = recordWrites({ agents: { update: defaultReply } });
    const queryClient = newQueryClient();
    // The list read before says the opposite of what the Hub has now.
    queryClient.setQueryData(
      agenticKeys.list("agents"),
      agents.map((agent) => ({
        ...agent,
        skills: agent.id === "3" ? [{ id: "1" }] : [],
      }))
    );
    stubAgenticError(server, "agents", 403);
    const user = userEvent.setup();
    const { onClose } = renderModal(skill, queryClient);
    await waitFor(() =>
      expect(
        queryClient.getQueryState(agenticKeys.list("agents"))?.status
      ).toBe("error")
    );

    const [migrator, runner, ...managed] = agents;
    stubAgentic(server, {
      agents: [migrator, { ...runner, skills: [other] }, ...managed],
    });
    void queryClient.refetchQueries(agenticKeys.list("agents"));
    await pick(user, "Agents", "Test Runner");
    await submit(user);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(
      writes.agents.update.map(({ id, skills }) => [
        id,
        skills?.map((it) => it.id),
      ])
    ).toEqual([["3", ["7", "1"]]]);
  });

  it("attaches a skill stored with a value the form refuses, and does not write it", async () => {
    const writes = recordWrites({ agents: { update: defaultReply } });
    const user = userEvent.setup();
    const { onClose } = renderModal({
      ...skill,
      sourceType: "git",
      repoUrl: "git@github.com:org/skills.git",
      content: undefined,
    });

    await pick(user, "Agents", "Test Runner");
    await submit(user);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(writes.skills.update).toEqual([]);
    expect(writes.agents.update.map(({ id }) => id)).toEqual(["3"]);
  });

  it("attaches a new skill once it is created", async () => {
    const writes = recordWrites({
      skills: { create: createdAs99 },
      hub: { skill: defaultReply },
    });
    const user = userEvent.setup();
    const { onClose, onCreated } = renderModal(null);

    await fillNewSkill(user);
    await pick(user, "Applications", "Billing");
    await submit(user);

    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onCreated.mock.calls[0][0].id).toBe(writes.hub.skill[0].skillId);
    expect(writes.hub.skill[0].add).toEqual([
      { scope: "application", resource: { id: 1 } },
    ]);
  });

  it("creates no second skill when Save retries a failed attachment", async () => {
    let isRefused = true;
    const writes = recordWrites({
      skills: { create: createdAs99 },
      hub: {
        skill: () =>
          isRefused
            ? agenticError(409, "The application is locked.")
            : undefined,
      },
    });
    const user = userEvent.setup();
    const { onClose, onCreated } = renderModal(null);

    await fillNewSkill(user);
    await pick(user, "Applications", "Billing");
    await submit(user);

    await screen.findByRole("dialog", { name: "Edit skill" });
    expect(unsavedAlerts()).toEqual([
      ["Not attached to Billing", "The application is locked."],
    ]);
    expect(onClose).not.toHaveBeenCalled();

    isRefused = false;
    await submit(user);
    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    expect(writes.skills.create).toHaveLength(1);
    expect(writes.skills.update).toEqual([]);
    expect(writes.hub.skill).toHaveLength(2);
  });

  it("stays open when an edit's detach fails, with the pick kept", async () => {
    recordWrites({
      skills: { update: defaultReply },
      agents: { update: agenticError(500, "Try later.") },
    });
    const user = userEvent.setup();
    const { onClose, pushNotification } = renderModal(skill);

    await pick(user, "Agents", "Code Migrator");
    await submit(user);

    await waitFor(() =>
      expect(unsavedAlerts()).toEqual([
        ["Not detached from Code Migrator", "Try later."],
      ])
    );
    // The skill itself was not written.
    expect(pushNotification).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(chips("Agents")).toEqual(["Planner"]);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Save" })).toHaveFocus()
    );
    expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
  });

  it("keeps what is typed during a save whose attachment fails", async () => {
    let refuse = () => {};
    const refused = new Promise<void>((resolve) => {
      refuse = resolve;
    });
    const writes = recordWrites({
      skills: { update: defaultReply },
      agents: {
        update: async () => {
          await refused;
          return agenticError(500, "Try later.");
        },
      },
    });
    const user = userEvent.setup();
    renderModal(skill);
    const description = () =>
      screen.getByRole("textbox", { name: "Description" });

    await user.type(description(), " One.");
    await pick(user, "Agents", "Test Runner");
    await submit(user);
    await waitFor(() => expect(writes.agents.update).toHaveLength(1));
    await user.type(description(), " Two.");
    refuse();

    await waitFor(() => expect(unsavedAlerts()).toHaveLength(1));
    expect(description()).toHaveValue("Guidance. One. Two.");
    // The next Save writes what was typed.
    await submit(user);
    await waitFor(() =>
      expect(writes.skills.update.map((it) => it.description)).toEqual([
        "Guidance. One.",
        "Guidance. One. Two.",
      ])
    );
    // Save also tries the agent again. Wait for that write, so that it does not
    // reach the next test.
    await waitFor(() => expect(writes.agents.update).toHaveLength(2));
  });

  it("attaches nothing when the skill itself is not saved", async () => {
    const writes = recordWrites({ skills: { create: agenticError(500) } });
    const user = userEvent.setup();
    const { onClose, pushNotification } = renderModal(null);

    await fillNewSkill(user);
    await pick(user, "Agents", "Test Runner");
    await submit(user);

    await waitFor(() =>
      expect(pushNotification).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Skill could not be created" })
      )
    );
    expect(writes.agents.update).toEqual([]);
    expect(onClose).not.toHaveBeenCalled();
  });
});
