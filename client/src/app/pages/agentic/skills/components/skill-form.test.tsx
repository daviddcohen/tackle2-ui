import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw/http";

import { Agent, Skill, SkillRequest } from "@app/agentic";
import { NotificationsContext } from "@app/components/NotificationsContext";
import {
  AgenticWriteLog,
  AgenticWriteReplies,
  agenticError,
  defaultReply,
  recordAgenticWrites,
  stubAgentic,
} from "@app/test-config/agentic-stubs";
import {
  createMockNotifications,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@app/test-config/test-utils";
import { MAX_SKILL_FILE_BYTES } from "@app/utils/skills";
import { server } from "@mocks/server";

import { SkillForm, skillNameFromFile } from "./skill-form";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);

const skill: Skill = {
  id: "1",
  name: "Spring Boot to Quarkus migration",
  description: "Guidance.",
  sourceType: "inline",
  content: "# Spring Boot to Quarkus",
  associations: [],
};

let writes: AgenticWriteLog<"skills">;
/** Records the skill writes; only the `expected` operations succeed. */
const recordWrites = (expected: AgenticWriteReplies<"skills">) => {
  writes = recordAgenticWrites(server, "skills", expected);
};
const createdAs99 = (request: SkillRequest) =>
  ({ ...request, id: "99" }) as Skill;

const nameField = () => screen.getByRole("textbox", { name: /^Name/ });
const description = () => screen.getByRole("textbox", { name: "Description" });
const content = () => screen.getByRole("textbox", { name: /^Content/ });
const setContent = (value: string) =>
  fireEvent.change(content(), { target: { value } });
const saveButton = () =>
  screen.getByRole("button", { name: /^(Save|Create)$/ });

const submit = async (user: ReturnType<typeof userEvent.setup>) => {
  // Blur first: validation on blur briefly disables Save.
  await user.tab();
  await waitFor(() => expect(saveButton()).toBeEnabled());
  // jsdom does not submit through the footer button's `form` attribute.
  fireEvent.submit(document.getElementById("skill-form")!);
};

const renderForm = (current: Skill | null) => {
  const { pushNotification, ...rest } = createMockNotifications();
  const onClose = jest.fn();
  render(
    <NotificationsContext.Provider value={{ pushNotification, ...rest }}>
      <SkillForm skill={current} onClose={onClose} />
    </NotificationsContext.Provider>
  );
  return { pushNotification, onClose, user: userEvent.setup() };
};

/** Opens Edit on a skill that the Hub has with the same values. */
const editForm = (current: Skill) => {
  stubAgentic(server, { skills: [current] });
  return renderForm(current);
};

beforeEach(() => {
  stubAgentic(server, {
    skills: [skill],
    skillCollections: [],
    agents: [] as Agent[],
  });
  recordWrites({});
  server.use(
    http.get("/hub/archetypes", () => HttpResponse.json([])),
    http.get("/hub/applications", () => HttpResponse.json([]))
  );
});

describe("SkillForm", () => {
  it("titles its sections with headings", () => {
    renderForm(null);
    for (const name of ["General", "Source", "Usage"]) {
      expect(screen.getByRole("heading", { level: 2, name })).toBeVisible();
    }
  });

  it("sends the load policy it changed to", async () => {
    recordWrites({ update: defaultReply });
    const { onClose, user } = renderForm(skill);
    expect(
      screen.getByRole("radio", { name: "Available when needed" })
    ).toBeChecked();
    await user.click(screen.getByRole("radio", { name: "Always followed" }));
    await submit(user);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(writes.update[0].loadPolicy).toBe("rule");
  });

  it("refuses a new name with no Latin letters or digits", async () => {
    const { user } = renderForm(null);
    await user.type(nameField(), "移行スキル");
    setContent("# Do");
    await user.tab();
    expect(
      await screen.findByText(/^Name must include at least one Latin letter/)
    ).toBeInTheDocument();
    expect(saveButton()).toBeDisabled();
  });

  it("creates a skill, with the frontmatter its content lacks", async () => {
    recordWrites({ create: createdAs99 });
    const { onClose, user } = renderForm(null);
    await user.type(nameField(), "New migration skill");
    await user.type(description(), "Moves code: step by step.");
    setContent("# Do");
    await submit(user);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(writes.create[0].content).toBe(
      '---\nname: "new-migration-skill"\ndescription: "Moves code: step by step."\n---\n\n# Do'
    );
  });

  it("edits the body, and writes a changed description into the frontmatter it added", async () => {
    recordWrites({ update: defaultReply });
    const { onClose, user } = editForm({
      ...skill,
      content: '---\nname: "1"\ndescription: "Guidance."\n---\n\n# Quarkus',
    });
    expect(content()).toHaveValue("# Quarkus");
    await user.type(description(), " More.");
    await submit(user);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(writes.update[0].content).toBe(
      '---\nname: "1"\ndescription: "Guidance. More."\n---\n\n# Quarkus'
    );
  });

  it("keeps frontmatter the user wrote as it is", async () => {
    recordWrites({ update: defaultReply });
    const written =
      '---\nname: "1"\ndescription: "Guidance."\nlicense: Apache-2.0\n---\n\n# Quarkus';
    const { onClose, user } = editForm({ ...skill, content: written });
    expect(content()).toHaveValue(written);
    await user.type(description(), " More.");
    await submit(user);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(writes.update[0].content).toBe(written);
  });

  it("keeps the content another user saved while the form was open", async () => {
    recordWrites({ update: defaultReply });
    const { onClose, user } = renderForm(skill);
    await user.type(nameField(), " 2");
    const theirs = '---\nname: "1"\ndescription: "Guidance."\n---\n\n# Theirs';
    stubAgentic(server, { skills: [{ ...skill, content: theirs }] });
    await submit(user);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(writes.update[0]).toMatchObject({
      name: "Spring Boot to Quarkus migration 2",
      content: theirs,
    });
  });

  it("lets Save fix a skill that is not ready for want of frontmatter", async () => {
    recordWrites({ update: defaultReply });
    const reason = "inline content is not a valid skill: no YAML frontmatter";
    const { onClose, user } = editForm({
      ...skill,
      readiness: { ready: false, message: reason },
    });
    expect(screen.getByText(reason)).toBeInTheDocument();
    expect(
      screen.getByText("Save to add the missing frontmatter.")
    ).toBeInTheDocument();
    await submit(user);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(writes.update[0].content).toMatch(/^---\nname: "1"\n/);
  });

  it("refuses frontmatter the Hub would refuse, with the reason", async () => {
    const { user } = renderForm(null);
    await user.type(nameField(), "New migration skill");
    setContent("---\nname: new-migration-skill\n---\n# Do");
    await user.click(content());
    await user.tab();
    await waitFor(() =>
      expect(content()).toHaveAccessibleDescription(
        expect.stringContaining("Frontmatter needs a description")
      )
    );
    expect(saveButton()).toBeDisabled();
  });

  it("says why Save is off when the stored name is too short", async () => {
    // A skill made outside the UI may have a name of two letters.
    renderForm({ ...skill, id: "go", name: "go" });
    expect(
      await screen.findByText("Name must be at least 3 characters.")
    ).toBeInTheDocument();
    expect(saveButton()).toBeDisabled();
  });

  it("refuses content over 1 MiB, with the frontmatter a save adds", async () => {
    const { user } = renderForm(null);
    await user.type(nameField(), "Big");
    setContent("x".repeat(MAX_SKILL_FILE_BYTES));
    await user.click(content());
    await user.tab();
    expect(
      await screen.findByText("Content must be at most 1 MB.")
    ).toBeInTheDocument();
    expect(saveButton()).toBeDisabled();
  });

  it("refuses the frontmatter name of another skill, not its own", async () => {
    const named = (name: string, body = "# Body") =>
      `---\nname: ${name}\ndescription: Guidance.\n---\n${body}`;
    const mine = { ...skill, content: named("house-rules") };
    stubAgentic(server, {
      skills: [mine, { ...skill, id: "2", content: named("java-upgrade") }],
    });
    renderForm(mine);

    setContent(named("java-upgrade"));
    await waitFor(() => {
      // The form knows the taken names only once the skills are read.
      fireEvent.blur(content());
      expect(content()).toHaveAccessibleDescription(
        expect.stringContaining("already exists")
      );
    });
    expect(saveButton()).toBeDisabled();

    setContent(named("house-rules", "# More"));
    await waitFor(() => expect(saveButton()).toBeEnabled());
  });

  describe("when the Hub refuses the save", () => {
    const createRefused = async (message: string | undefined, text: string) => {
      recordWrites({ create: agenticError(500, message) });
      const form = renderForm(null);
      await form.user.type(nameField(), "Taken skill");
      setContent(text);
      await submit(form.user);
      return form;
    };

    it("shows a taken name on the name, and refuses it again", async () => {
      const { onClose, user } = await createRefused(
        'skillcards.konveyor.io "taken-skill" already exists',
        "# Do"
      );
      const taken = "A skill with this name already exists.";
      expect(await screen.findByText(taken)).toBeInTheDocument();
      await waitFor(() => expect(nameField()).toHaveFocus());
      expect(onClose).not.toHaveBeenCalled();

      await user.clear(nameField());
      await user.type(nameField(), "Taken skill");
      await user.tab();
      expect(await screen.findByText(taken)).toBeInTheDocument();
      await waitFor(() => expect(saveButton()).toBeDisabled());
    });

    it("shows a taken frontmatter name on the content, not on the name", async () => {
      await createRefused(
        'skillcards.konveyor.io "taken" already exists',
        "---\nname: taken\ndescription: Migrates.\n---\n# Do"
      );
      await waitFor(() =>
        expect(content()).toHaveAccessibleDescription(
          expect.stringContaining(
            "A skill with this frontmatter name already exists."
          )
        )
      );
      expect(
        screen.queryByText("A skill with this name already exists.")
      ).not.toBeInTheDocument();
    });

    it("shows a refused field on that field, with the Hub's words", async () => {
      await createRefused(
        'skillcards.konveyor.io "taken-skill" is invalid: spec.inline: Too long: may not be more than 65536 bytes',
        "# Do"
      );
      await waitFor(() =>
        expect(content()).toHaveAccessibleDescription(
          expect.stringContaining("may not be more than 65536 bytes")
        )
      );
    });

    it("shows any other failure as a toast and stays open", async () => {
      const { onClose, pushNotification } = await createRefused(
        undefined,
        "# Do"
      );
      await waitFor(() =>
        expect(pushNotification).toHaveBeenCalledWith(
          expect.objectContaining({
            title: "Skill could not be created",
            variant: "danger",
          })
        )
      );
      expect(onClose).not.toHaveBeenCalled();
      expect(content()).toHaveValue("# Do");
    });
  });

  describe("content file", () => {
    const upload = (text: string, name: string, type = "text/markdown") =>
      // Dropped, because the file chooser does not offer other types.
      userEvent
        .setup({ applyAccept: false })
        .upload(
          document.querySelector<HTMLInputElement>("input[type=file]")!,
          new File([text], name, { type })
        );
    const text =
      "---\nname: ejb-to-cdi\ndescription: Replace EJBs with CDI.\n---\n# EJB to CDI";

    it("fills the content and the empty Name and Description", async () => {
      renderForm(null);
      await upload(text, "SKILL.md");

      await waitFor(() => expect(content()).toHaveValue(text));
      expect(nameField()).toHaveValue("ejb-to-cdi");
      expect(description()).toHaveValue("Replace EJBs with CDI.");
    });

    it("moves the focus to the empty content after Clear", async () => {
      const { user } = renderForm(null);
      await upload(text, "SKILL.md");
      await waitFor(() => expect(content()).toHaveValue(text));
      await user.click(screen.getByRole("button", { name: "Clear" }));
      expect(content()).toHaveValue("");
      expect(content()).toHaveFocus();
    });

    it("keeps a typed Name and Description", async () => {
      const { user } = renderForm(null);
      await user.type(nameField(), "Mine");
      await user.type(description(), "My words.");
      await upload(text, "SKILL.md");

      await waitFor(() => expect(content()).toHaveValue(text));
      expect(nameField()).toHaveValue("Mine");
      expect(description()).toHaveValue("My words.");
    });

    it.each([
      {
        name: "huge.md",
        type: "text/markdown",
        text: "x".repeat(MAX_SKILL_FILE_BYTES + 1),
        reason: "Max file size of 1MB exceeded. Upload a smaller file.",
      },
      {
        name: "photo.png",
        type: "image/png",
        text: "PNG",
        reason: "Upload a Markdown or text file.",
      },
    ])(
      "refuses $name, says why and keeps the content",
      async ({ name, type, text, reason }) => {
        renderForm(null);
        setContent("# Mine");
        await upload(text, name, type);

        expect(
          await screen.findByRole("heading", {
            name: new RegExp(`${name} was not imported`),
          })
        ).toBeInTheDocument();
        expect(screen.getByText(reason)).toBeInTheDocument();
        expect(content()).toHaveValue("# Mine");
      }
    );
  });
});

describe("SkillForm sources", () => {
  const repoUrl = () =>
    screen.getByRole("textbox", { name: /^Repository URL/ });
  const branch = () => screen.getByRole("textbox", { name: "Branch" });

  /** Opens Create skill, types a name and picks this source type. */
  const startCreate = async (source: "Git" | "OCI image") => {
    recordWrites({ create: createdAs99 });
    const form = renderForm(null);
    await form.user.type(nameField(), "My skill");
    await form.user.click(screen.getByRole("button", { name: source }));
    return form;
  };

  it.each([
    ["Inline", /^Content/, "Content is required for inline skills."],
    ["Git", /^Repository URL/, "Repository URL is required for Git skills."],
    [
      "OCI image",
      /^Image reference/,
      "Image reference is required for OCI image skills.",
    ],
  ])("needs the source of a skill: %s", async (source, label, reason) => {
    const { user } = renderForm(null);
    await user.type(nameField(), "My skill");
    await user.click(screen.getByRole("button", { name: source }));
    await user.click(screen.getByRole("textbox", { name: label }));
    await user.tab();

    expect(await screen.findByText(reason)).toBeInTheDocument();
    expect(saveButton()).toBeDisabled();
  });

  it("creates a skill from a Git repository, without a branch for the default one", async () => {
    const { onClose, user } = await startCreate("Git");
    await user.type(repoUrl(), "https://github.com/org/skills");
    await user.type(
      screen.getByRole("textbox", { name: "Path" }),
      "skills/quarkus"
    );
    await submit(user);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(writes.create[0]).toMatchObject({
      name: "My skill",
      sourceType: "git",
      repoUrl: "https://github.com/org/skills",
      repoPath: "skills/quarkus",
    });
    expect(writes.create[0]).not.toHaveProperty("repoBranch");
  });

  it("creates a skill from a directory of an image", async () => {
    const { onClose, user } = await startCreate("OCI image");
    await user.type(
      screen.getByRole("textbox", { name: /^Image reference/ }),
      "quay.io/konveyor/skills:latest"
    );
    await user.type(screen.getByRole("textbox", { name: "Path" }), "plan");
    await submit(user);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(writes.create[0]).toMatchObject({
      name: "My skill",
      sourceType: "oci",
      imageRef: "quay.io/konveyor/skills:latest",
      repoPath: "plan",
    });
  });

  it("shows a stored branch, and sends none once it is cleared", async () => {
    recordWrites({ update: defaultReply });
    const { onClose, user } = editForm({
      ...skill,
      sourceType: "git",
      content: undefined,
      repoUrl: "https://github.com/org/skills",
      repoBranch: "develop",
    });
    expect(branch()).toHaveValue("develop");
    await user.clear(branch());
    await submit(user);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(writes.update[0]).not.toHaveProperty("repoBranch");
  });

  it.each([
    [
      "git@github.com:org/skills.git",
      "Enter the http or https URL of a public Git repository.",
    ],
    [
      "https://user:token@git.example.com/org/skills.git",
      "Enter the URL without a user name or password.",
    ],
  ])("refuses the repository URL %s", async (url, reason) => {
    const { user } = await startCreate("Git");
    await user.type(repoUrl(), url);
    await user.tab();
    await waitFor(() =>
      expect(repoUrl()).toHaveAccessibleDescription(
        expect.stringContaining(reason)
      )
    );
    expect(saveButton()).toBeDisabled();
  });
});

describe("skillNameFromFile", () => {
  it.each([
    ["the frontmatter name", "---\nname: ejb-to-cdi\n---\n# EJB", "ejb-to-cdi"],
    ["the first heading", "Intro\n\n#  EJB to CDI  \n## Steps", "EJB to CDI"],
    ["the file name", "No heading here.", "SKILL"],
  ])("takes %s", (_, content, name) => {
    expect(skillNameFromFile("SKILL.md", content)).toBe(name);
  });
});
