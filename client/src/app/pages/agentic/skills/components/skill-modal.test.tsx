import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw/http";

import { Agent, Skill, SkillCollection } from "@app/agentic";
import {
  recordAgenticWrites,
  stubAgentic,
  stubAgenticError,
} from "@app/test-config/agentic-stubs";
import { withCapabilities } from "@app/test-config/capabilities";
import {
  fireEvent,
  render,
  screen,
  waitFor,
} from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import { SkillModal } from "./skill-modal";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);

const skill: Skill = {
  id: "1",
  name: "Logging conventions",
  description: "Guidance.",
  sourceType: "inline",
  content: "# Logging",
  associations: [
    { scope: "agent", resource: { id: "2", name: "Code Migrator" } },
    { scope: "archetype", resource: { id: 1, name: "Spring Boot" } },
    { scope: "application", resource: { id: 1, name: "Billing" } },
    { scope: "application", resource: { id: 2, name: "Payments" } },
  ],
};
const member = { id: skill.id, name: skill.name };
const collection: SkillCollection = {
  id: "java",
  name: "Java foundation",
  description: "",
  skills: [member],
};
const agents = [
  { id: "2", name: "Code Migrator", skills: [member] },
  { id: "3", name: "Test Runner", skills: [] },
] as unknown as Agent[];

beforeEach(() => {
  stubAgentic(server, {
    skills: [skill],
    skillCollections: [collection],
    agents,
  });
  server.use(
    http.get("/hub/archetypes", () => HttpResponse.json([])),
    http.get("/hub/applications", () => HttpResponse.json([]))
  );
});

const renderModal = (current: Skill | null, onClose = jest.fn()) =>
  render(<SkillModal isOpen formKey={1} skill={current} onClose={onClose} />);

/** The warning, a heading below the modal's title. */
const warning = (name: RegExp) =>
  screen.findByRole("heading", { level: 2, name });

describe("SkillModal", () => {
  it("counts what the skill is attached to and the collections it is in", async () => {
    renderModal(skill);
    expect(
      await warning(
        /This skill is attached to 1 agent, 1 archetype, and 2 applications, and is in 1 skill collection\. Changes apply everywhere it is attached\.$/
      )
    ).toBeInTheDocument();
  });

  it("counts only the attachments the Hub serves", async () => {
    withCapabilities({ hubScopeSkills: false });
    renderModal(skill);
    expect(
      await warning(
        /This skill is attached to 1 agent, and is in 1 skill collection\./
      )
    ).toBeInTheDocument();
  });

  it("does not warn for a skill used nowhere", async () => {
    const unused = { ...skill, associations: [] };
    stubAgentic(server, { skills: [unused], skillCollections: [], agents: [] });
    renderModal(unused);
    expect(await screen.findByText("Loading")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText("Loading")).toBeNull());
    expect(screen.queryByRole("heading", { name: /alert:/ })).toBeNull();
  });

  it("counts an agent that got the skill after the page was read", async () => {
    stubAgentic(server, { skills: [skill], skillCollections: [], agents });
    renderModal({ ...skill, associations: [] });
    expect(
      await warning(/This skill is attached to 1 agent\./)
    ).toBeInTheDocument();
  });

  it("says usage is unchecked when the collections cannot be read", async () => {
    stubAgenticError(server, "skillCollections", 403);
    renderModal(skill);
    expect(
      await warning(
        /Usage could not be checked\. Changes apply everywhere this skill is attached\.$/
      )
    ).toBeInTheDocument();
  });

  it("stays open while the save runs", async () => {
    let answer = () => {};
    const answered = new Promise<void>((resolve) => (answer = resolve));
    recordAgenticWrites(server, "skills", { update: () => answered });
    const onClose = jest.fn();
    const user = userEvent.setup();
    renderModal(skill, onClose);
    await user.type(
      screen.getByRole("textbox", { name: "Description" }),
      " More."
    );
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Save" })).toBeEnabled()
    );
    fireEvent.submit(document.getElementById("skill-form")!);

    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled()
    );
    await user.keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();
    answer();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });
});
