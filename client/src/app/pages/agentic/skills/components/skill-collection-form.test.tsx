import {
  QueryClient,
  QueryClientProvider,
  onlineManager,
} from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";

import { Agent, Skill, SkillCollection } from "@app/agentic";
import { NotificationsContext } from "@app/components/NotificationsContext";
import { agenticKeys } from "@app/queries/agentic";
import {
  AgenticWriteLog,
  agenticError,
  defaultReply,
  recordAgenticWrites,
  stubAgentic,
  stubAgenticError,
} from "@app/test-config/agentic-stubs";
import { withCapabilities } from "@app/test-config/capabilities";
import {
  act,
  createMockNotifications,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import { SkillCollectionModal } from "./skill-collection-form";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);

const mockGrantedScopes = { agents: true };
jest.mock("@app/auth", () => {
  const scopes = jest.requireActual("@app/scopes");
  return {
    ...jest.requireActual("@app/auth"),
    useHasSomeScopes: (required: string[]) =>
      required !== scopes.agenticAgentsWriteScopes || mockGrantedScopes.agents,
  };
});

type User = ReturnType<typeof userEvent.setup>;

const skills: Skill[] = ["Coding standards", "Quarkus", "House rules"].map(
  (name, index) => ({
    id: `${index + 1}`,
    name,
    description: "",
    sourceType: "inline",
  })
);

const collection: SkillCollection = {
  id: "1",
  name: "Security and compliance",
  description: "Security skills.",
  skills: [{ id: "1", name: "Coding standards" }],
};
const having = (...ids: string[]): SkillCollection => ({
  ...collection,
  skills: skills.filter(({ id }) => ids.includes(id)),
});

const uses = [{ id: "1" }];
const agents = [
  { id: "1", name: "Code Migrator", skillCollections: uses },
  { id: "2", name: "Test Runner", skillCollections: [] },
  {
    id: "3",
    name: "Platform agent",
    skillCollections: uses,
    operatorManaged: true,
  },
] as Agent[];

let collectionWrites: AgenticWriteLog<"skillCollections">;
let agentWrites: AgenticWriteLog<"agents">;

/** Serves these skills and agents, and accepts every write. */
const serve = (current: SkillCollection, currentAgents = agents) => {
  stubAgentic(server, {
    skills,
    skillCollections: [current],
    agents: currentAgents,
  });
  collectionWrites = recordAgenticWrites(server, "skillCollections", {
    create: defaultReply,
    update: defaultReply,
  });
  agentWrites = recordAgenticWrites(server, "agents", { update: defaultReply });
};

beforeEach(() => {
  mockGrantedScopes.agents = true;
  serve(collection);
});

const newQueryClient = () =>
  new QueryClient({ defaultOptions: { queries: { retry: false } } });

const renderForm = (
  current: SkillCollection | null,
  queryClient = newQueryClient()
) => {
  const { pushNotification, ...rest } = createMockNotifications();
  const onClose = jest.fn();
  const form = (shown: SkillCollection | null) => (
    <QueryClientProvider client={queryClient}>
      <NotificationsContext.Provider value={{ pushNotification, ...rest }}>
        <SkillCollectionModal
          isOpen
          formKey={1}
          collection={shown}
          onClose={onClose}
        />
      </NotificationsContext.Provider>
    </QueryClientProvider>
  );
  const { rerender } = render(form(current));
  return {
    pushNotification,
    onClose,
    user: userEvent.setup(),
    /** The page reads the collection again while the form is open. */
    readAgain: (shown: SkillCollection) => rerender(form(shown)),
  };
};

const nameInput = () => screen.getByRole("textbox", { name: "Name" });
const descriptionInput = () =>
  screen.getByRole("textbox", { name: "Description" });
const imageInput = () =>
  screen.getByRole("textbox", { name: "Image reference" });
const picker = (label: "Skills" | "Agents") =>
  screen.getByRole("combobox", { name: label });
const saveButton = () =>
  screen.getByRole("button", { name: /^(Save|Create)$/ });
const remove = (user: User, name: string) =>
  user.click(screen.getByRole("button", { name: `Remove ${name}` }));

const pick = async (user: User, label: "Skills" | "Agents", name: string) => {
  await waitFor(() => expect(picker(label)).toBeEnabled());
  await user.click(picker(label));
  await user.click(await screen.findByText(name));
  await user.keyboard("{Escape}");
};

const submit = async (user: User) => {
  await user.tab();
  await waitFor(() => expect(saveButton()).toBeEnabled());
  // jsdom does not submit through the footer button's `form` attribute.
  fireEvent.submit(document.getElementById("skill-collection-form")!);
};

/** The id of each agent written, with the collections it was given. */
const agentsWritten = () =>
  agentWrites.update.map(({ id, skillCollections }) => [
    id,
    (skillCollections ?? []).map(({ id }) => id),
  ]);

describe("SkillCollectionForm", () => {
  it("creates a collection and adds it to the picked agents", async () => {
    const { onClose, user } = renderForm(null);
    await user.type(nameInput(), "New collection");
    await pick(user, "Skills", "Quarkus");
    await pick(user, "Agents", "Test Runner");
    await submit(user);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(collectionWrites.create).toEqual([
      { name: "New collection", description: "", skills: [{ id: "2" }] },
    ]);
    expect(agentsWritten()).toEqual([["2", ["new-collection"]]]);
  });

  it("creates a collection from an image, with no skill to pick", async () => {
    const { onClose, user } = renderForm(null);
    await user.type(nameInput(), "Bundle");
    await user.click(screen.getByRole("button", { name: "OCI image" }));
    expect(screen.queryByRole("combobox", { name: "Skills" })).toBeNull();
    expect(saveButton()).toBeDisabled();
    await user.type(imageInput(), "quay.io/konveyor/skills:1");
    await user.click(screen.getByRole("radio", { name: "Always followed" }));
    await submit(user);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(collectionWrites.create).toEqual([
      {
        name: "Bundle",
        description: "",
        skills: [],
        image: "quay.io/konveyor/skills:1",
        loadPolicy: "rule",
      },
    ]);
  });

  it("changes the image of a collection, and says who uses its skills now", async () => {
    const bundle: SkillCollection = {
      id: "2",
      name: "Bundle",
      description: "",
      skills: [{ id: "1", name: "Coding standards" }],
      image: "quay.io/konveyor/skills:1",
      loadPolicy: "rule",
    };
    stubAgentic(server, {
      skills,
      skillCollections: [bundle, collection],
      agents: [{ ...agents[1], skills: uses }] as Agent[],
    });
    const { onClose, user } = renderForm(bundle);
    await waitFor(() => expect(picker("Agents")).toBeEnabled());
    expect(screen.queryByRole("group", { name: "Source type" })).toBeNull();
    expect(screen.queryByText(/^Its skills are used by/)).toBeNull();

    await user.clear(imageInput());
    expect(
      await screen.findByText("Image reference is required.")
    ).toBeInTheDocument();
    await user.type(imageInput(), "quay.io/konveyor/skills:2");
    expect(
      await screen.findByText(
        "Its skills are used by Security and compliance and Test Runner."
      )
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Skills that the new image does not have will be deleted."
      )
    ).toBeInTheDocument();
    await submit(user);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(collectionWrites.update).toEqual([
      {
        id: "2",
        name: "Bundle",
        description: "",
        skills: [],
        image: "quay.io/konveyor/skills:2",
        loadPolicy: "rule",
      },
    ]);
  });

  it("saves a new name, description and skills in one update", async () => {
    const { onClose, pushNotification, user } = renderForm(collection);
    await user.clear(nameInput());
    await user.type(nameInput(), "Security baseline");
    await user.type(descriptionInput(), " More.");
    await pick(user, "Skills", "Quarkus");
    await submit(user);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(collectionWrites.update).toEqual([
      {
        id: "1",
        name: "Security baseline",
        description: "Security skills. More.",
        skills: [{ id: "1" }, { id: "2" }],
      },
    ]);
    expect(agentsWritten()).toEqual([]);
    expect(pushNotification).toHaveBeenCalledWith({
      title: "Skill collection updated",
      variant: "success",
    });
  });

  it.each([
    [
      "Security and compliance",
      "A skill collection with this name already exists.",
    ],
    ["x".repeat(121), "Name must be at most 120 characters."],
    ["移行スキル集", /^Name must include at least one Latin letter/],
  ])("refuses the name %s", async (name, reason) => {
    const { user } = renderForm(null);
    await pick(user, "Skills", "Quarkus");
    await user.type(nameInput(), name);
    await user.tab();
    expect(await screen.findByText(reason)).toBeInTheDocument();
    expect(saveButton()).toBeDisabled();
  });

  it("without `entityDescriptions`, keeps the name on edit and has no description", () => {
    withCapabilities({ entityDescriptions: false });
    renderForm(collection);
    expect(nameInput()).toBeDisabled();
    expect(nameInput()).toHaveAccessibleDescription(
      "Names cannot be changed after creation."
    );
    expect(screen.queryByRole("textbox", { name: "Description" })).toBeNull();
  });

  it("needs a skill", async () => {
    const { user } = renderForm(collection);
    await user.type(descriptionInput(), " More.");
    await waitFor(() => expect(saveButton()).toBeEnabled());
    await remove(user, "Coding standards");
    expect(
      await screen.findByText("Select at least one skill.")
    ).toBeInTheDocument();
    expect(saveButton()).toBeDisabled();
  });

  it("needs no skill while it has a repository or image entry", async () => {
    const withEntry: SkillCollection = {
      ...collection,
      sourceEntries: [
        {
          name: "rules",
          sourceType: "git",
          location: "https://github.com/org/skills",
        },
      ],
    };
    serve(withEntry);
    const { onClose, user } = renderForm(withEntry);
    expect(
      screen.getByText("Also has rules, which cannot be changed here.")
    ).toBeInTheDocument();
    await remove(user, "Coding standards");
    await submit(user);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(collectionWrites.update[0].skills).toEqual([]);
  });

  it("shows a deleted skill by its id, and saves without it", async () => {
    const withDeleted: SkillCollection = {
      ...collection,
      skills: [...collection.skills, { id: "old-skill", name: "old-skill" }],
    };
    serve(withDeleted);
    const { onClose, user } = renderForm(withDeleted);
    await remove(user, "old-skill");
    await submit(user);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(collectionWrites.update[0].skills).toEqual([{ id: "1" }]);
  });

  it("saves the rest when the skills and agents cannot be loaded", async () => {
    stubAgenticError(server, "skills", 403);
    stubAgenticError(server, "agents", 403);
    const { onClose, user } = renderForm(collection);
    expect(
      await screen.findByText("Skills could not be loaded.")
    ).toBeInTheDocument();
    expect(
      await screen.findByText("Agents could not be loaded.")
    ).toBeInTheDocument();
    expect(picker("Skills")).toBeDisabled();
    expect(picker("Agents")).toBeDisabled();
    await user.type(descriptionInput(), " More.");
    await submit(user);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(collectionWrites.update[0].skills).toEqual([{ id: "1" }]);
    expect(agentsWritten()).toEqual([]);
  });

  it("keeps the skills another user added and removed since the form opened", async () => {
    serve(having("1"));
    const { onClose, readAgain, user } = renderForm(having("1"));
    await pick(user, "Skills", "Quarkus");
    serve(having("3"));
    readAgain(having("3"));
    await submit(user);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(collectionWrites.update[0].skills).toEqual([
      { id: "3" },
      { id: "2" },
    ]);
  });

  it("shows a name the Hub has on the name field, and refuses it again", async () => {
    collectionWrites = recordAgenticWrites(server, "skillCollections", {
      create: agenticError(
        500,
        'skillcollections.konveyor.io "taken" already exists'
      ),
    });
    const { onClose, user } = renderForm(null);
    await user.type(nameInput(), "taken");
    await pick(user, "Skills", "Quarkus");
    await submit(user);

    const taken = "A skill collection with this name already exists.";
    expect(await screen.findByText(taken)).toBeInTheDocument();
    expect(nameInput()).toHaveFocus();
    expect(onClose).not.toHaveBeenCalled();

    await user.clear(nameInput());
    await user.type(nameInput(), "taken");
    expect(await screen.findByText(taken)).toBeInTheDocument();
    expect(saveButton()).toBeDisabled();
  });

  it("stays open with what was typed when the save fails, also after Escape", async () => {
    let refuse = () => {};
    const refused = new Promise<void>((resolve) => {
      refuse = resolve;
    });
    recordAgenticWrites(server, "skillCollections", {
      update: async () => {
        await refused;
        return agenticError(500, "Failed.");
      },
    });
    const { onClose, pushNotification, user } = renderForm(collection);
    await user.type(descriptionInput(), " More.");
    await submit(user);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled()
    );
    await user.keyboard("{Escape}");
    refuse();

    await waitFor(() =>
      expect(pushNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Skill collection could not be updated",
          message: "Failed.",
        })
      )
    );
    expect(onClose).not.toHaveBeenCalled();
    expect(descriptionInput()).toHaveValue("Security skills. More.");
  });
});

describe("SkillCollectionForm agents", () => {
  it("starts from the agents that use it, and locks the managed ones", async () => {
    renderForm(collection);
    expect(
      await screen.findByText(
        "Platform agent is managed by Konveyor and cannot be removed here."
      )
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Remove Code Migrator" })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Remove Platform agent" })
    ).toBeNull();
  });

  it("writes only the agents the user changed, not those another user did", async () => {
    const { onClose, user } = renderForm(collection);
    await waitFor(() => expect(picker("Agents")).toBeEnabled());
    await remove(user, "Code Migrator");
    // While the form is open, someone renames the managed agent and adds the
    // collection to Test Runner, and the list is read again.
    serve(
      collection,
      agents.map(
        (agent) =>
          ({
            ...agent,
            name: agent.id === "3" ? "Renamed agent" : agent.name,
            skillCollections: uses,
          }) as Agent
      )
    );
    act(() => onlineManager.setOnline(false));
    act(() => onlineManager.setOnline(true));
    await screen.findByText(/^Renamed agent is managed by Konveyor/);
    expect(
      screen.queryByRole("button", { name: /^Remove (Code|Test)/ })
    ).toBeNull();
    await submit(user);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(agentsWritten()).toEqual([["1", []]]);
    expect(collectionWrites.update).toEqual([]);
  });

  it("detaches no agent the user did not touch, after an old list and a failed read", async () => {
    const queryClient = newQueryClient();
    // The list read before says the opposite of what the Hub has now.
    queryClient.setQueryData(
      agenticKeys.list("agents"),
      agents.map((agent) => ({
        ...agent,
        skillCollections: agent.id === "2" ? uses : [],
      }))
    );
    stubAgenticError(server, "agents", 403);
    const { onClose, user } = renderForm(collection, queryClient);
    await waitFor(() =>
      expect(
        queryClient.getQueryState(agenticKeys.list("agents"))?.status
      ).toBe("error")
    );
    expect(picker("Agents")).toBeDisabled();

    serve(collection, [
      agents[0],
      { ...agents[1], skillCollections: [{ id: "9" }] } as Agent,
      agents[2],
    ]);
    void queryClient.refetchQueries(agenticKeys.list("agents"));
    await pick(user, "Agents", "Test Runner");
    await submit(user);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(agentsWritten()).toEqual([["2", ["9", "1"]]]);
  });

  it("cannot be changed without the right to edit agents", async () => {
    mockGrantedScopes.agents = false;
    renderForm(collection);
    expect(
      await screen.findByText(
        "You need permission to edit agents to change this field."
      )
    ).toBeInTheDocument();
    expect(picker("Agents")).toBeDisabled();
    expect(await screen.findByText("Code Migrator")).toBeInTheDocument();
  });

  it("names the agents written and those that failed, with why", async () => {
    recordAgenticWrites(server, "agents", {
      update: ({ id }) =>
        id === "1" ? agenticError(500, "The Hub is down") : undefined,
    });
    const { onClose, pushNotification, user } = renderForm(collection);
    await pick(user, "Agents", "Test Runner");
    await remove(user, "Code Migrator");
    await submit(user);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    const { title, message } = pushNotification.mock.lastCall![0];
    expect(title).toBe("Some agent changes could not be saved");
    const { container } = render(<>{message}</>);
    expect(
      within(container)
        .getAllByRole("listitem")
        .map((line) => line.textContent)
    ).toEqual([
      "The skill collection was saved.",
      "Saved: Test Runner",
      "The Hub is down: Code Migrator",
    ]);
  });
});
