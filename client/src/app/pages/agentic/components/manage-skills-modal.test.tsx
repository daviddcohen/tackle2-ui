import * as React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";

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
import {
  createMockNotifications,
  render,
  screen,
  waitFor,
  within,
} from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import { ManageSkillsModal, ManageSkillsTarget } from "./manage-skills-modal";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);
jest.mock("react-router", () => jest.requireActual("react-router"));

const skill = (
  id: string,
  name: string,
  associations: Skill["associations"] = [],
  description = ""
): Skill => ({ id, name, description, sourceType: "inline", associations });

const javaEE = { id: 1, name: "Java EE Application" };
const springBoot = { id: 10, name: "Spring Boot" };

// Archetypes 1 and 10 share a digit, and target profile 1 shares its id with
// archetype 1: the dialog must not mix them up.
const skills: Skill[] = [
  skill(
    "3",
    "Jakarta EE namespace migration",
    [
      { scope: "archetype", resource: javaEE },
      { scope: "archetype", resource: springBoot },
    ],
    "Rename javax packages to jakarta."
  ),
  skill("4", "Quarkus best practices", [
    { scope: "targetProfile", resource: { id: 1, name: "Quarkus 3.x" } },
  ]),
  {
    ...skill("5", "Corporate coding standards", [
      { scope: "archetype", resource: springBoot },
    ]),
    loadPolicy: "rule",
    operatorManaged: true,
  },
];

const archetype: ManageSkillsTarget = { scope: "archetype", ...javaEE };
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
  archetypes: [javaEE, springBoot],
};

const newQueryClient = () =>
  new QueryClient({
    defaultOptions: { queries: { retry: false, cacheTime: 1000 } },
  });

const renderModal = (
  target: ManageSkillsTarget,
  queryClient = newQueryClient()
) => {
  const { pushNotification, ...rest } = createMockNotifications();
  const onClose = jest.fn();
  render(
    <QueryClientProvider client={queryClient}>
      <NotificationsContext.Provider value={{ pushNotification, ...rest }}>
        <MemoryRouter>
          <ManageSkillsModal target={target} onClose={onClose} />
        </MemoryRouter>
      </NotificationsContext.Provider>
    </QueryClientProvider>
  );
  return { pushNotification, onClose };
};

const saveButton = () => screen.getByRole("button", { name: "Save" });
const openPicker = async () =>
  userEvent.click(await screen.findByRole("combobox", { name: "Skills" }));
// Click the option's text, as a user does (the checkbox is inside it).
const toggleOption = async (name: string) =>
  userEvent.click(within(await screen.findByRole("menu")).getByText(name));
const picked = async () =>
  (await screen.findAllByRole("button", { name: /^Remove / })).map((button) =>
    button.getAttribute("aria-label")?.replace("Remove ", "")
  );

beforeEach(() => stubAgentic(server, { skills }));

describe("ManageSkillsModal", () => {
  it.each([
    [archetype, "Jakarta EE namespace migration"],
    [targetProfile, "Quarkus best practices"],
  ])("starts from the $scope's own skills", async (target, own) => {
    renderModal(target);
    expect(
      await screen.findByRole("dialog", {
        name: `Manage skills for ${target.name}`,
      })
    ).toBeInTheDocument();
    expect(await picked()).toEqual([own]);
    expect(saveButton()).toBeDisabled();
  });

  it("lists every skill, with what an application inherits from its archetypes", async () => {
    renderModal(application);
    await openPicker();
    const options = await screen.findAllByRole("menuitem");
    expect(options.map((option) => option.textContent?.trim())).toEqual([
      "Corporate coding standardsAlways followed · Inherited from Spring Boot",
      "Jakarta EE namespace migrationInherited from Java EE Application, Spring Boot · Rename javax packages to jakarta.",
      "Quarkus best practices",
    ]);
  });

  it("saves the whole set of an archetype and says so", async () => {
    const writes = recordAgenticWrites(server, "skillAssociations", {
      archetype: defaultReply,
    });
    const { onClose, pushNotification } = renderModal(archetype);
    await openPicker();
    await toggleOption("Corporate coding standards");
    await userEvent.click(saveButton());

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(writes.archetype).toEqual([
      { archetypeId: 1, skills: [{ id: "3" }, { id: "5" }] },
    ]);
    expect(pushNotification).toHaveBeenCalledWith({
      title: "Skills for Java EE Application updated",
      variant: "success",
    });
  });

  it("saves a target profile under its archetype, with its last skill removed", async () => {
    const writes = recordAgenticWrites(server, "skillAssociations", {
      targetProfile: defaultReply,
    });
    const { onClose } = renderModal(targetProfile);
    await userEvent.click(
      await screen.findByRole("button", {
        name: "Remove Quarkus best practices",
      })
    );
    await userEvent.click(saveButton());

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(writes.targetProfile).toEqual([
      { archetypeId: 7, targetProfileId: 1, skills: [] },
    ]);
  });

  it("stays open with the picks when the save fails, also after Escape", async () => {
    let refuse = () => {};
    const refused = new Promise<void>((resolve) => {
      refuse = resolve;
    });
    recordAgenticWrites(server, "skillAssociations", {
      application: async () => {
        await refused;
        return agenticError(400, "Unknown skill id 9.");
      },
    });
    const { onClose, pushNotification } = renderModal(application);
    await openPicker();
    await toggleOption("Quarkus best practices");
    await userEvent.click(saveButton());
    await userEvent.keyboard("{Escape}");
    refuse();

    await waitFor(() =>
      expect(pushNotification).toHaveBeenCalledWith({
        title: "Skills for Customer Management could not be saved",
        message: "Unknown skill id 9.",
        variant: "danger",
      })
    );
    expect(onClose).not.toHaveBeenCalled();
    expect(await picked()).toEqual(["Quarkus best practices"]);
    expect(saveButton()).toBeEnabled();
  });

  // Save replaces the whole set, so an old starting set would undo another
  // user's change.
  it("starts from a fresh read, not from cached skills", async () => {
    const queryClient = newQueryClient();
    queryClient.setQueryData(
      agenticKeys.list("skills"),
      skills.map((item) => ({ ...item, associations: [] }))
    );
    const answer = stubAgenticPending(server, "skills");
    renderModal(archetype, queryClient);
    expect(await screen.findByRole("progressbar")).toBeInTheDocument();
    expect(screen.queryByRole("combobox")).toBeNull();
    answer();
    expect(await picked()).toEqual(["Jakarta EE namespace migration"]);
  });

  it("keeps the picks when a later read fails", async () => {
    const queryClient = newQueryClient();
    renderModal(archetype, queryClient);
    await openPicker();
    await toggleOption("Quarkus best practices");

    stubAgenticError(server, "skills", 403);
    await queryClient.refetchQueries(agenticKeys.list("skills"));
    await waitFor(() =>
      expect(
        queryClient.getQueryState(agenticKeys.list("skills"))?.status
      ).toBe("error")
    );
    expect(await picked()).toEqual([
      "Jakarta EE namespace migration",
      "Quarkus best practices",
    ]);
    expect(saveButton()).toBeEnabled();
  });

  it("cannot be saved when the attached skills are unknown", async () => {
    stubAgentic(server, {
      skills: skills.map((item) => ({ ...item, associations: undefined })),
    });
    renderModal(archetype);
    expect(
      await screen.findByText("Attached skills are not available")
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
  });

  it("cannot be saved when the skills could not be loaded", async () => {
    stubAgenticError(server, "skills", 403);
    renderModal(archetype);
    expect(
      await screen.findByText("Skills could not be loaded")
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
  });

  it("points to the skills page when no skill exists", async () => {
    stubAgentic(server, { skills: [] });
    renderModal(application);
    expect(
      await screen.findByRole("link", { name: "Go to skills" })
    ).toHaveAttribute("href", "/skills");
  });
});
