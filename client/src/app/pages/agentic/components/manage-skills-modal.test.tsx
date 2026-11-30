import * as React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";

import { Skill } from "@app/agentic";
import { NotificationsContext } from "@app/components/NotificationsContext";
import { agenticKeys } from "@app/queries/agentic";
import {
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
  renderHook,
  screen,
  waitFor,
  within,
} from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import {
  ManageSkillsModal,
  ManageSkillsTarget,
  manageSkillsButtonId,
  useCanManageSkills,
} from "./manage-skills-modal";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);
jest.mock("react-router-dom", () => jest.requireActual("react-router-dom"));
jest.mock("@app/Constants", () => ({
  ...jest.requireActual("@app/Constants"),
  isAgenticEnabled: true,
}));

const mockGrantedScopes = { all: true };
jest.mock("@app/auth", () => ({
  ...jest.requireActual("@app/auth"),
  useHasSomeScopes: () => mockGrantedScopes.all,
}));

const skill = (
  id: string,
  name: string,
  associations: Skill["associations"] = [],
  description = ""
): Skill => ({ id, name, description, sourceType: "inline", associations });

// Archetype 1 and target profile 1 share an id: only the scope tells them apart.
const skills: Skill[] = [
  skill(
    "3",
    "Jakarta EE namespace migration",
    [{ scope: "archetype", resource: { id: 1, name: "Java EE Application" } }],
    "Rename javax packages to jakarta."
  ),
  skill("4", "Quarkus best practices", [
    { scope: "targetProfile", resource: { id: 1, name: "Quarkus 3.x" } },
  ]),
  {
    ...skill("5", "Corporate coding standards", [
      {
        scope: "application",
        resource: { id: 1, name: "Customer Management" },
      },
    ]),
    loadPolicy: "rule" as const,
  },
];

const archetype: ManageSkillsTarget = {
  scope: "archetype",
  id: 1,
  name: "Java EE Application",
};
const targetProfile: ManageSkillsTarget = {
  scope: "targetProfile",
  id: 1,
  name: "Quarkus 3.x",
  archetype: { id: 7, name: "Java EE Application" },
};
const application: ManageSkillsTarget = {
  scope: "application",
  id: 1,
  name: "Customer Management",
};

const serveSkills = (list: Skill[] = skills) =>
  stubAgentic(server, { skills: list });

const newQueryClient = () =>
  new QueryClient({
    defaultOptions: { queries: { retry: false, cacheTime: 1000 } },
  });

const renderModal = (
  target: ManageSkillsTarget | null,
  queryClient = newQueryClient()
) => {
  const notifications = createMockNotifications();
  const onClose = jest.fn();
  render(
    <QueryClientProvider client={queryClient}>
      <NotificationsContext.Provider value={notifications}>
        <MemoryRouter>
          <ManageSkillsModal target={target} onClose={onClose} />
        </MemoryRouter>
      </NotificationsContext.Provider>
    </QueryClientProvider>
  );
  return { notifications, onClose, queryClient };
};

const saveButton = () => screen.getByRole("button", { name: "Save" });

const openPicker = async () =>
  userEvent.click(await screen.findByRole("combobox", { name: "Skills" }));

// Click the option's text, as a user does (the checkbox is inside it).
const toggleOption = async (name: string) =>
  userEvent.click(
    within(await screen.findByRole("listbox")).getByText(name, { exact: true })
  );

beforeEach(() => {
  mockGrantedScopes.all = true;
});

describe("ManageSkillsModal", () => {
  it("renders nothing while closed", () => {
    serveSkills();
    renderModal(null);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("names the archetype and preselects only its direct skills", async () => {
    serveSkills();
    renderModal(archetype);

    const dialog = await screen.findByRole("dialog", {
      name: "Manage skills for Java EE Application",
    });
    expect(
      within(dialog).getByText(
        "Agents can use these skills in every stage when they migrate applications in this archetype, whichever target profile the run uses."
      )
    ).toBeInTheDocument();
    expect(
      await within(dialog).findByRole("button", {
        name: "Remove Jakarta EE namespace migration",
      })
    ).toBeInTheDocument();
    // Same id, other scope: not this archetype's.
    expect(
      within(dialog).queryByRole("button", {
        name: "Remove Quarkus best practices",
      })
    ).toBeNull();
    expect(
      within(dialog).getByText(
        "Select the skills to attach to this archetype. Agents can use them whichever target profile a run uses, so attach a skill that fits only one target to that target profile instead."
      )
    ).toBeInTheDocument();
    expect(saveButton()).toBeDisabled();
  });

  it("announces the description and links the helper to the picker", async () => {
    serveSkills();
    renderModal(archetype);

    const dialog = await screen.findByRole("dialog", {
      name: "Manage skills for Java EE Application",
    });
    expect(dialog).toHaveAccessibleDescription(
      "Agents can use these skills in every stage when they migrate applications in this archetype, whichever target profile the run uses."
    );
    expect(
      await screen.findByRole("combobox", { name: "Skills" })
    ).toHaveAccessibleDescription(
      "Select the skills to attach to this archetype. Agents can use them whichever target profile a run uses, so attach a skill that fits only one target to that target profile instead."
    );
  });

  it("refuses to edit when a skill's associations are unknown", async () => {
    // On the Hub associations are unknown for every skill at once (the
    // attachments could not be read), not for one.
    serveSkills(
      [...skills, skill("9", "Unknown usage")].map((entry) => ({
        ...entry,
        associations: undefined,
      }))
    );
    renderModal(archetype);

    expect(
      await screen.findByText(
        "Attached skills are not available. Try again later."
      )
    ).toBeInTheDocument();
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
  });

  it("lists every skill by name with how agents use it, then its description", async () => {
    serveSkills();
    renderModal(archetype);
    await openPicker();

    const options = await screen.findAllByRole("menuitem");
    expect(options.map((option) => option.textContent?.trim())).toEqual([
      "Corporate coding standardsAlways followed",
      "Jakarta EE namespace migrationAvailable when needed · Rename javax packages to jakarta.",
      "Quarkus best practicesAvailable when needed",
    ]);
  });

  it("enables Save only while the selection differs from the saved set", async () => {
    serveSkills();
    renderModal(archetype);
    await openPicker();

    await toggleOption("Quarkus best practices");
    expect(saveButton()).toBeEnabled();
    await toggleOption("Quarkus best practices");
    expect(saveButton()).toBeDisabled();
  });

  it("sends the whole selected set for an archetype and confirms with a toast", async () => {
    serveSkills();
    const requests = recordAgenticWrites(server, "skillAssociations", {
      archetype: defaultReply,
    }).archetype;
    const { notifications, onClose } = renderModal(archetype);
    await openPicker();
    await toggleOption("Corporate coding standards");
    await userEvent.click(saveButton());

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(requests).toEqual([
      { archetypeId: 1, skills: [{ id: "3" }, { id: "5" }] },
    ]);
    expect(notifications.pushNotification).toHaveBeenCalledWith({
      title: "Skills for Java EE Application updated",
      variant: "success",
    });
  });

  it("writes a target profile under its archetype and names both", async () => {
    serveSkills();
    const requests = recordAgenticWrites(server, "skillAssociations", {
      targetProfile: defaultReply,
    }).targetProfile;
    const { notifications } = renderModal(targetProfile);

    expect(
      await screen.findByRole("dialog", {
        name: "Manage skills for Quarkus 3.x (Java EE Application)",
      })
    ).toHaveAccessibleDescription(
      "Agents can use these skills in every stage when a migration plan runs on this target profile."
    );
    expect(
      await screen.findByRole("combobox", { name: "Skills" })
    ).toHaveAccessibleDescription(
      "Select the skills to attach to this target profile. Skills for Java EE Application itself are attached on the archetype."
    );
    await userEvent.click(
      await screen.findByRole("button", {
        name: "Remove Quarkus best practices",
      })
    );
    await userEvent.click(saveButton());

    await waitFor(() =>
      expect(requests).toEqual([
        { archetypeId: 7, targetProfileId: 1, skills: [] },
      ])
    );
    expect(notifications.pushNotification).toHaveBeenCalledWith({
      title: "Skills for Quarkus 3.x (Java EE Application) updated",
      variant: "success",
    });
  });

  it("keeps the dialog and the selection when an application save fails", async () => {
    serveSkills();
    recordAgenticWrites(server, "skillAssociations", {
      application: agenticError(400, "Unknown skill id 9."),
    });
    const { notifications, onClose } = renderModal(application);

    expect(
      await screen.findByRole("dialog", {
        name: "Manage skills for Customer Management",
      })
    ).toHaveAccessibleDescription(
      "Agents can use these skills in every stage when they migrate this application."
    );
    expect(
      await screen.findByRole("combobox", { name: "Skills" })
    ).toHaveAccessibleDescription(
      "Select the skills to attach to this application. Archetype skills are attached on each archetype, and target profile skills on each archetype's target profiles page."
    );
    await openPicker();
    await toggleOption("Quarkus best practices");
    await userEvent.click(saveButton());

    await waitFor(() =>
      expect(notifications.pushNotification).toHaveBeenCalledWith({
        title: "Skills for Customer Management could not be saved",
        message: "Unknown skill id 9.",
        variant: "danger",
      })
    );
    expect(onClose).not.toHaveBeenCalled();
    expect(
      screen.getByRole("button", { name: "Remove Quarkus best practices" })
    ).toBeInTheDocument();
    expect(saveButton()).toBeEnabled();
  });

  it("moves focus back to Save when a save fails", async () => {
    serveSkills();
    let answer: () => void = () => undefined;
    const answered = new Promise<void>((resolve) => (answer = resolve));
    recordAgenticWrites(server, "skillAssociations", {
      archetype: async () => {
        await answered;
        return agenticError(500, "Failed.");
      },
    });
    const { notifications } = renderModal(archetype);
    await openPicker();
    await toggleOption("Corporate coding standards");
    await userEvent.click(saveButton());
    // Closing the menu puts focus back in the picker, which the save
    // disables (a browser then drops focus to the page body).
    await waitFor(() =>
      expect(screen.getByRole("combobox", { name: "Skills" })).toBeDisabled()
    );
    expect(screen.getByRole("button", { name: /Save/ })).not.toHaveFocus();

    answer();
    await waitFor(() =>
      expect(notifications.pushNotification).toHaveBeenCalledWith(
        expect.objectContaining({ variant: "danger" })
      )
    );
    await waitFor(() => expect(saveButton()).toHaveFocus());
  });

  it("keeps the form and the selection when a background refetch fails", async () => {
    serveSkills();
    const { queryClient } = renderModal(archetype);
    await openPicker();
    await toggleOption("Quarkus best practices");
    expect(saveButton()).toBeEnabled();

    stubAgenticError(server, "skills", 403);
    await queryClient.refetchQueries({ queryKey: agenticKeys.list("skills") });
    await waitFor(() =>
      expect(
        queryClient.getQueryState(agenticKeys.list("skills"))?.status
      ).toBe("error")
    );

    expect(
      screen.queryByText("Skills could not be loaded. Try again later.")
    ).toBeNull();
    expect(
      screen.getByRole("button", { name: "Remove Quarkus best practices" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: "Remove Jakarta EE namespace migration",
      })
    ).toBeInTheDocument();
    expect(saveButton()).toBeEnabled();
  });

  it("starts from a fresh read, not from cached skills", async () => {
    const queryClient = newQueryClient();
    // The cache says the archetype has no skill; the server says it has one.
    queryClient.setQueryData(
      agenticKeys.list("skills"),
      skills.map((item) => ({ ...item, associations: [] }))
    );
    serveSkills();
    const answer = stubAgenticPending(server, "skills");
    renderModal(archetype, queryClient);

    expect(await screen.findByRole("progressbar")).toBeInTheDocument();
    expect(screen.queryByRole("combobox")).toBeNull();
    answer();
    expect(
      await screen.findByRole("button", {
        name: "Remove Jakarta EE namespace migration",
      })
    ).toBeInTheDocument();
  });

  it("ignores Escape while a save is running", async () => {
    serveSkills();
    let answer: () => void = () => undefined;
    const answered = new Promise<void>((resolve) => (answer = resolve));
    recordAgenticWrites(server, "skillAssociations", {
      archetype: async () => {
        await answered;
      },
    });
    const { onClose } = renderModal(archetype);
    await openPicker();
    await toggleOption("Corporate coding standards");
    await userEvent.click(saveButton());

    // The loading spinner joins the Save button's name. Save is only
    // aria-disabled, so it can still take focus.
    const savingButton = screen.getByRole("button", { name: /Save/ });
    await waitFor(() =>
      expect(savingButton).toHaveAttribute("aria-disabled", "true")
    );
    expect(savingButton).toBeEnabled();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
    await userEvent.keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    answer();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it("shows a spinner and a disabled Save while skills load", async () => {
    // Held, not delayed forever: an endless MSW delay keeps Jest from exiting.
    serveSkills();
    const answer = stubAgenticPending(server, "skills");
    renderModal(archetype);

    expect(await screen.findByRole("progressbar")).toHaveAttribute(
      "aria-valuetext",
      "Loading"
    );
    expect(saveButton()).toBeDisabled();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeEnabled();
    answer();
    expect(
      await screen.findByRole("combobox", { name: "Skills" })
    ).toBeInTheDocument();
  });

  it("says skills could not be loaded and offers only Close", async () => {
    stubAgenticError(server, "skills", 403);
    const { onClose } = renderModal(archetype);

    expect(
      await screen.findByText("Skills could not be loaded. Try again later.")
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
    await userEvent.click(
      within(screen.getByRole("dialog")).getAllByRole("button", {
        name: "Close",
      })[1]
    );
    expect(onClose).toHaveBeenCalled();
  });

  it("points to the skills page when no skill exists", async () => {
    serveSkills([]);
    const { onClose } = renderModal(application);

    expect(
      await screen.findByText(
        "No skills exist yet. Create a skill first, then attach it here."
      )
    ).toBeInTheDocument();
    const link = screen.getByRole("link", { name: "Go to skills" });
    expect(link).toHaveAttribute("href", "/skills");
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
    await userEvent.click(link);
    expect(onClose).toHaveBeenCalled();
  });
});

describe("ManageSkillsModal focus", () => {
  /** A trigger that disappears after a save, as an empty state does. */
  const Placement: React.FC = () => {
    const [target, setTarget] = React.useState<ManageSkillsTarget | null>(null);
    const [isSaved, setIsSaved] = React.useState(false);
    return (
      <QueryClientProvider client={newQueryClient()}>
        <MemoryRouter>
          {/* Keys make the trigger a new element, not the same one renamed. */}
          {isSaved ? (
            <button key="manage" id={manageSkillsButtonId(archetype)}>
              Manage skills
            </button>
          ) : (
            <button key="add" onClick={() => setTarget(archetype)}>
              Add skills
            </button>
          )}
          <ManageSkillsModal
            target={target}
            onClose={() => {
              setIsSaved(true);
              setTarget(null);
            }}
          />
        </MemoryRouter>
      </QueryClientProvider>
    );
  };

  it("moves focus to the Manage skills button when the trigger is gone", async () => {
    serveSkills();
    recordAgenticWrites(server, "skillAssociations", {
      archetype: defaultReply,
    });
    render(<Placement />);
    await userEvent.click(screen.getByRole("button", { name: "Add skills" }));
    await openPicker();
    await toggleOption("Corporate coding standards");
    await userEvent.click(saveButton());

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Manage skills" })
      ).toHaveFocus()
    );
  });
});

describe("ManageSkillsModal return focus per group", () => {
  const profile: ManageSkillsTarget = {
    scope: "targetProfile",
    id: 11,
    name: "Quarkus 3.x",
    archetype: { id: 1, name: "Java EE Application" },
  };

  it("gives each target's Manage skills button its own id", () => {
    expect(manageSkillsButtonId(archetype)).toBe("manage-skills-archetype-1");
    expect(manageSkillsButtonId(profile)).toBe(
      "manage-skills-targetProfile-11"
    );
    expect(manageSkillsButtonId({ scope: "application", id: 3 })).toBe(
      "manage-skills-application-3"
    );
  });

  /** Two groups on one page, as the archetype drawer shows them. */
  const Groups: React.FC<{ replaceTriggers?: boolean }> = ({
    replaceTriggers,
  }) => {
    const [target, setTarget] = React.useState<ManageSkillsTarget | null>(null);
    const [isClosed, setIsClosed] = React.useState(false);
    const groupButton = (groupTarget: ManageSkillsTarget, label: string) => (
      <button
        // A re-render that replaces the button keeps its id.
        key={`${label}-${replaceTriggers && isClosed ? "new" : "old"}`}
        id={manageSkillsButtonId(groupTarget)}
        onClick={() => setTarget(groupTarget)}
      >
        {label}
      </button>
    );
    return (
      <QueryClientProvider client={newQueryClient()}>
        <MemoryRouter>
          {groupButton(archetype, "Manage archetype skills")}
          {groupButton(profile, "Manage profile skills")}
          <ManageSkillsModal
            target={target}
            onClose={() => {
              setIsClosed(true);
              setTarget(null);
            }}
          />
        </MemoryRouter>
      </QueryClientProvider>
    );
  };

  it("returns focus to the group button that opened it", async () => {
    serveSkills();
    render(<Groups />);
    await userEvent.click(
      screen.getByRole("button", { name: "Manage profile skills" })
    );
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Close" })
    );

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Manage profile skills" })
      ).toHaveFocus()
    );
  });

  it("falls back to the target's group button when the opener was replaced", async () => {
    serveSkills();
    render(<Groups replaceTriggers />);
    await userEvent.click(
      screen.getByRole("button", { name: "Manage profile skills" })
    );
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Close" })
    );

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Manage profile skills" })
      ).toHaveFocus()
    );
  });
});

describe("ManageSkillsModal with ids that share digits", () => {
  // Archetype 1 and archetype 10, target profile 1 and target profile 11:
  // ids are compared whole, never as a prefix or a substring.
  const nearSkills: Skill[] = [
    skill(
      "21",
      "Jakarta EE namespace migration",
      [
        {
          scope: "archetype",
          resource: { id: 1, name: "Java EE Application" },
        },
        { scope: "archetype", resource: { id: 10, name: "Spring Boot" } },
      ],
      "Rename javax packages to jakarta."
    ),
    {
      ...skill("22", "Spring Boot 3 upgrade", [
        { scope: "archetype", resource: { id: 10, name: "Spring Boot" } },
      ]),
      loadPolicy: "rule",
    },
    skill("23", "Quarkus best practices", [
      { scope: "targetProfile", resource: { id: 1, name: "Quarkus 3.x" } },
    ]),
    skill("24", "Native image tuning", [
      { scope: "targetProfile", resource: { id: 11, name: "Quarkus native" } },
    ]),
    skill("25", "Logging conventions", [
      { scope: "archetype", resource: { id: 11, name: "Batch jobs" } },
    ]),
  ];

  it("preselects only archetype 1's own skills, not archetype 10's", async () => {
    serveSkills(nearSkills);
    renderModal(archetype);

    const dialog = await screen.findByRole("dialog", {
      name: "Manage skills for Java EE Application",
    });
    expect(
      await within(dialog).findByRole("button", {
        name: "Remove Jakarta EE namespace migration",
      })
    ).toBeInTheDocument();
    expect(
      within(dialog).queryByRole("button", {
        name: "Remove Spring Boot 3 upgrade",
      })
    ).toBeNull();
    expect(
      within(dialog).queryByRole("button", {
        name: "Remove Logging conventions",
      })
    ).toBeNull();
    expect(
      within(dialog).queryByRole("button", {
        name: "Remove Quarkus best practices",
      })
    ).toBeNull();
  });

  it("preselects only target profile 1's own skills, not target profile 11's", async () => {
    serveSkills(nearSkills);
    renderModal(targetProfile);

    const dialog = await screen.findByRole("dialog", {
      name: "Manage skills for Quarkus 3.x (Java EE Application)",
    });
    expect(
      await within(dialog).findByRole("button", {
        name: "Remove Quarkus best practices",
      })
    ).toBeInTheDocument();
    expect(
      within(dialog).queryByRole("button", {
        name: "Remove Native image tuning",
      })
    ).toBeNull();
    expect(
      within(dialog).queryByRole("button", {
        name: "Remove Jakarta EE namespace migration",
      })
    ).toBeNull();
  });

  it("names only the archetypes that really have the skill as inherited", async () => {
    serveSkills(nearSkills);
    renderModal({
      ...application,
      archetypes: [
        { id: 1, name: "Java EE Application" },
        { id: 10, name: "Spring Boot" },
      ],
    });
    await openPicker();

    const options = await screen.findAllByRole("menuitem");
    // How agents use it, then where it is inherited from, then the
    // description. Archetype 11 is not one of the application's.
    expect(options.map((option) => option.textContent?.trim())).toEqual([
      "Jakarta EE namespace migrationAvailable when needed · Inherited from Java EE Application, Spring Boot · Rename javax packages to jakarta.",
      "Logging conventionsAvailable when needed",
      "Native image tuningAvailable when needed",
      "Quarkus best practicesAvailable when needed",
      "Spring Boot 3 upgradeAlways followed · Inherited from Spring Boot",
    ]);
  });
});

describe("useCanManageSkills", () => {
  it("needs the skill write scope", () => {
    expect(renderHook(() => useCanManageSkills()).result.current).toBe(true);
    mockGrantedScopes.all = false;
    expect(renderHook(() => useCanManageSkills()).result.current).toBe(false);
  });

  it("is false on a server that keeps no attached skills, even with the scope", () => {
    withCapabilities({ hubScopeSkills: false });
    expect(renderHook(() => useCanManageSkills()).result.current).toBe(false);
  });
});
