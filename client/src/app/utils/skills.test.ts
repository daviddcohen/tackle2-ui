import {
  frontmatterResourceName,
  inlineSkillContentError,
  ownedFrontmatterBody,
  parseSkillFrontmatter,
  validateSkillMarkdown,
  withSkillFrontmatter,
} from "./skills";

const skill = (header: string, body = "# Title\n\nDo the thing.") =>
  `---\n${header}\n---\n\n${body}`;

describe("a SKILL.md", () => {
  it("is read into its name, description and body", () => {
    const md = skill(
      "name: java-upgrade\ndescription: >\n  Upgrades\n  Java.\nlicense: MIT"
    );
    expect(validateSkillMarkdown(md)).toEqual([]);
    expect(parseSkillFrontmatter(md)).toEqual({
      ok: true,
      frontmatter: {
        name: "java-upgrade",
        description: "Upgrades Java.",
        extra: [],
      },
      body: "# Title\n\nDo the thing.",
    });
    expect(frontmatterResourceName(md)).toBe("java-upgrade");
  });

  // The controller refuses each of these: the card would never be Ready.
  it.each([
    ["without frontmatter", "# Title", { code: "noFrontmatter" }],
    [
      "with frontmatter that does not end",
      "---\nname: a\n",
      { code: "unterminatedFrontmatter" },
    ],
    [
      "with frontmatter that is not YAML",
      skill("name: a\ndescription: Use when: needed"),
      { code: "invalidYamlAt", params: { line: 3 } },
    ],
    ["without a name", skill("description: d"), { code: "noName" }],
    ["without a description", skill("name: a"), { code: "noDescription" }],
    [
      "with unknown fields",
      skill("name: a\ndescription: d\nzeta: 1\nauthor: me"),
      { code: "unexpectedFields", params: { fields: "author, zeta" } },
    ],
    [
      "with a name that is not allowed",
      skill("name: a--b\ndescription: d"),
      { code: "nameInvalid", params: { name: "a--b" } },
    ],
    [
      "with a name that is too long",
      skill(`name: ${"a".repeat(65)}\ndescription: d`),
      { code: "nameTooLong", params: { count: 65 } },
    ],
    [
      "with a description that is too long",
      skill(`name: a\ndescription: ${"d".repeat(1025)}`),
      { code: "descriptionTooLong", params: { count: 1025 } },
    ],
  ])("is refused %s", (_what, md, issue) => {
    expect(validateSkillMarkdown(md)).toEqual([issue]);
  });
});

describe("skill content typed in the form", () => {
  const fields = { name: "a", description: 'Say "hi": now' };

  it("may leave out the frontmatter, which is then added and hidden again", () => {
    expect(inlineSkillContentError("Body")).toBeUndefined();
    const md = withSkillFrontmatter("Body", fields);
    expect(validateSkillMarkdown(md)).toEqual([]);
    expect(ownedFrontmatterBody(md, fields)).toBe("Body");
  });

  it("keeps frontmatter the user wrote as it is", () => {
    const md = skill("# note\nname: a\ndescription: d\nlicense: MIT");
    expect(withSkillFrontmatter(md, fields)).toBe(md);
    expect(
      ownedFrontmatterBody(md, { name: "a", description: "d" })
    ).toBeUndefined();
  });
});
