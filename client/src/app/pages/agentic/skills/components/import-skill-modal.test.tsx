import userEvent from "@testing-library/user-event";

import { Skill, SkillRequest } from "@app/agentic";
import {
  agenticError,
  recordAgenticWrites,
  stubAgentic,
} from "@app/test-config/agentic-stubs";
import { render, screen, waitFor } from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import { ImportSkillModal, parseSkillName } from "./import-skill-modal";

const skills: Skill[] = [
  {
    id: "1",
    name: "Corporate coding standards",
    description: "",
    sourceType: "inline",
    content: "# Corporate coding standards",
  },
  { id: "2", name: "Quarkus", description: "", sourceType: "inline" },
];

describe("parseSkillName", () => {
  it("takes the first heading, else the file name", () => {
    expect(parseSkillName("a.md", "intro\n# My skill\n## Sub")).toBe(
      "My skill"
    );
    expect(parseSkillName("my-skill.md", "no heading")).toBe("my-skill");
  });

  it("skips the frontmatter, whose comments are not headings", () => {
    const frontmatter =
      "---\n# Skill metadata\nname: ejb-to-cdi\ndescription: Replace EJBs.\n---\n";
    expect(parseSkillName("a.md", `${frontmatter}Intro\n# EJB to CDI\n`)).toBe(
      "EJB to CDI"
    );
    // No heading in the body: the frontmatter name, then the file name.
    expect(parseSkillName("a.md", `${frontmatter}Body`)).toBe("ejb-to-cdi");
    expect(
      parseSkillName("my-skill.md", "---\ndescription: d\n---\nBody")
    ).toBe("my-skill");
  });
});

describe("ImportSkillModal", () => {
  let created: SkillRequest[];

  beforeEach(() => {
    stubAgentic(server, { skills });
    created = recordAgenticWrites(server, "skills", {
      create: (request) => ({ ...request, id: "9" }) as Skill,
    }).create;
  });

  const upload = async (name: string, text: string) => {
    const user = userEvent.setup();
    const input = document.querySelector<HTMLInputElement>(
      "#import-skill-modal input[type=file]"
    );
    await user.upload(
      input!,
      new File([text], name, { type: "text/markdown" })
    );
    return user;
  };

  it("prefills an editable name and rejects a duplicate", async () => {
    render(<ImportSkillModal isOpen onClose={jest.fn()} />);
    const user = await upload("dup.md", "# Corporate coding standards\nBody");

    const name = await screen.findByDisplayValue("Corporate coding standards");
    expect(
      await screen.findByText("agentic.skill.validation.nameDuplicate")
    ).toBeInTheDocument();
    const importButton = screen.getByRole("button", {
      name: "agentic.skill.importConfirm",
    });
    expect(importButton).toBeDisabled();

    await user.clear(name);
    await user.type(name, "Corporate coding standards v2");
    await waitFor(() => expect(importButton).toBeEnabled());
  });

  it("refuses a name with no Latin letters or digits when the file does not name the skill", async () => {
    render(<ImportSkillModal isOpen onClose={jest.fn()} />);
    await upload("japanese.md", "# 移行スキル\nBody");
    expect(
      await screen.findByText("agentic.common.nameNoLetters")
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "agentic.skill.importConfirm" })
    ).toBeDisabled();
  });

  it("takes a Japanese name when the frontmatter names the skill", async () => {
    const onClose = jest.fn();
    render(<ImportSkillModal isOpen onClose={onClose} />);
    const user = await upload(
      "japanese.md",
      "---\nname: migration-skill\ndescription: Migrates.\n---\n# 移行スキル\nBody"
    );
    expect(await screen.findByDisplayValue("移行スキル")).toBeInTheDocument();
    const importButton = screen.getByRole("button", {
      name: "agentic.skill.importConfirm",
    });
    await waitFor(() => expect(importButton).toBeEnabled());
    expect(screen.queryByText("agentic.common.nameNoLetters")).toBeNull();
    await user.click(importButton);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(created[0]).toEqual(expect.objectContaining({ name: "移行スキル" }));
  });

  it("shows a frontmatter name the Hub already has on the file, not as a notification", async () => {
    recordAgenticWrites(server, "skills", {
      create: agenticError(
        500,
        'skillcards.agentic.konveyor.io "taken-skill" already exists'
      ),
    });
    const onClose = jest.fn();
    render(<ImportSkillModal isOpen onClose={onClose} />);
    const user = await upload(
      "taken.md",
      "---\nname: taken-skill\ndescription: Taken.\n---\nBody"
    );
    const importButton = screen.getByRole("button", {
      name: "agentic.skill.importConfirm",
    });
    await waitFor(() => expect(importButton).toBeEnabled());
    await user.click(importButton);

    expect(
      await screen.findByText(
        "agentic.skill.validation.frontmatterNameDuplicate"
      )
    ).toBeInTheDocument();
    expect(screen.queryByText("agentic.skill.createFailed")).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("keeps a taken frontmatter name refused after the content is edited", async () => {
    recordAgenticWrites(server, "skills", {
      create: agenticError(
        500,
        'skillcards.agentic.konveyor.io "taken-skill" already exists'
      ),
    });
    render(<ImportSkillModal isOpen onClose={jest.fn()} />);
    const user = await upload(
      "taken.md",
      "---\nname: taken-skill\ndescription: Taken.\n---\nBody"
    );
    const importButton = screen.getByRole("button", {
      name: "agentic.skill.importConfirm",
    });
    await waitFor(() => expect(importButton).toBeEnabled());
    await user.click(importButton);
    await screen.findByText(
      "agentic.skill.validation.frontmatterNameDuplicate"
    );

    // A whitespace edit keeps the same frontmatter name: still taken.
    const content = document.querySelector<HTMLTextAreaElement>(
      "#import-skill-modal textarea"
    );
    await user.type(content!, " ");
    expect(
      screen.getByText("agentic.skill.validation.frontmatterNameDuplicate")
    ).toBeInTheDocument();
    expect(importButton).toBeDisabled();
  });

  it("refuses a file whose frontmatter the Hub would refuse", async () => {
    render(<ImportSkillModal isOpen onClose={jest.fn()} />);
    await upload(
      "skill.md",
      "---\nname: brand-new-skill\n---\n# Brand new skill"
    );
    expect(
      await screen.findByText("agentic.skills.validation.noDescription")
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "agentic.skill.importConfirm" })
    ).toBeDisabled();
  });

  it("creates the Skill without using the help text as its description", async () => {
    const onClose = jest.fn();
    render(<ImportSkillModal isOpen onClose={onClose} />);
    const user = await upload("new.md", "# Brand new skill\nBody");
    await screen.findByDisplayValue("Brand new skill");
    const importButton = screen.getByRole("button", {
      name: "agentic.skill.importConfirm",
    });
    await waitFor(() => expect(importButton).toBeEnabled());
    await user.click(importButton);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(created).toEqual([
      {
        name: "Brand new skill",
        description: "",
        sourceType: "inline",
        // The file has no SKILL.md frontmatter: it gets one, or the
        // controller would refuse the skill.
        content:
          '---\nname: "brand-new-skill"\ndescription: "Brand new skill"\n---\n\n# Brand new skill\nBody',
      },
    ]);
  });

  it("names the Skill from the file and takes its frontmatter description", async () => {
    const onClose = jest.fn();
    render(<ImportSkillModal isOpen onClose={onClose} />);
    const content =
      "---\n# Skill metadata\nname: ejb-to-cdi\ndescription: Replace stateless EJBs with CDI beans.\n---\n# EJB to CDI\nBody";
    const user = await upload("SKILL.md", content);
    await screen.findByDisplayValue("EJB to CDI");
    const importButton = screen.getByRole("button", {
      name: "agentic.skill.importConfirm",
    });
    await waitFor(() => expect(importButton).toBeEnabled());
    await user.click(importButton);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(created).toEqual([
      {
        name: "EJB to CDI",
        description: "Replace stateless EJBs with CDI beans.",
        sourceType: "inline",
        content,
      },
    ]);
  });
});
