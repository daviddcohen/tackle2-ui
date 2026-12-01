import { existsSync, readFileSync } from "fs";
import { dirname, join } from "path";

import {
  VERIFICATION_REASONS,
  WORKFLOW_RUN_REASONS,
} from "@app/api/agentic/contract";
import * as rest from "@app/api/rest/agentic";
import * as executionCommon from "@app/api/rest/agentic/execution-common";
import { PROPOSED_AGENTIC_PATHS } from "@app/api/rest/agentic/paths";
import { PROVIDER_CATALOG } from "@app/pages/agentic/models/components/provider-catalog";
import {
  SKILL_DESCRIPTION_MAX_LENGTH,
  SKILL_FRONTMATTER_ALLOWED_FIELDS,
  SKILL_NAME_MAX_LENGTH,
} from "@app/utils/skills";

import { capabilities } from "./capabilities";
import { AGENT_RUN_CONTAINERS, RECORDING_SKIP_REASONS } from "./observability";
import type { ProviderType } from "./types";

// The hand-off doc has a table row per capability key (section 3) and per
// proposed route (section 5). These checks keep the doc and the code in step
// both ways: a new key or route needs a row, a removed one loses its row.
// They check that names, limits and cells are present, not what the text
// says about them.
const root = join(__dirname, "../../../..");
const doc = readFileSync(join(root, "docs/agentic-handoff.md"), "utf8");

/**
 * The doc's text from a heading line to the next heading of its level or
 * above.
 */
const sectionText = (heading: string) => {
  const start = doc.indexOf(`\n${heading}`);
  if (start === -1) throw new Error(`no heading ${heading}`);
  const level = heading.indexOf(" ");
  const next = new RegExp(`\n#{1,${level}} `, "g");
  next.lastIndex = start + 1;
  const end = next.exec(doc)?.index ?? doc.length;
  return doc.slice(start, end);
};

/** The table rows of a text, with their first cell when it is code. */
const tableRows = (text: string) => {
  const rows: [key: string, row: string][] = [];
  for (const line of text.split("\n")) {
    const key = /^\| `([^`]+)` +\|/.exec(line)?.[1];
    if (key != null) rows.push([key, line]);
  }
  return rows;
};

/** The table rows of one numbered `##` section, with their first cell. */
const sectionRows = (number: number) => {
  const start = doc.indexOf(`\n## ${number}. `);
  const end = doc.indexOf(`\n## ${number + 1}. `, start);
  if (start === -1 || end === -1) throw new Error(`no section ${number}`);
  return tableRows(doc.slice(start, end));
};

// Every Provider type: the compiler checks the keys against `ProviderType`.
const PROVIDER_TYPES: Record<ProviderType, true> = {
  anthropic: true,
  azure_openai: true,
  vertex: true,
  ollama: true,
  openai: true,
  other: true,
};

describe("docs/agentic-handoff.md", () => {
  it("has one section 3 row per capability key", () => {
    expect(
      sectionRows(3)
        .map(([key]) => key)
        .sort()
    ).toEqual(Object.keys(capabilities).sort());
  });

  it("has one section 5 row per proposed route, with its path", () => {
    const routes = sectionRows(5).filter(([, row]) => row.includes("`/hub/"));
    expect(routes.map(([key]) => key).sort()).toEqual(
      Object.keys(PROPOSED_AGENTIC_PATHS).sort()
    );
    for (const [key, row] of routes) {
      const path =
        PROPOSED_AGENTIC_PATHS[key as keyof typeof PROPOSED_AGENTIC_PATHS];
      expect(row).toContain(`\`${path}\``);
    }
  });

  it("names client files that exist", () => {
    const paths = new Set(
      [...doc.matchAll(/`(client\/[^`\s]+)`/g)].map(([, path]) => path)
    );
    expect(
      [...paths].filter(
        (path) =>
          !existsSync(join(root, path.includes("*") ? dirname(path) : path))
      )
    ).toEqual([]);
  });

  it("names the REST functions that rely on their callers", () => {
    const list = /The others rely on their callers[^:]*:([^.]*)\./.exec(
      sectionText("## 2. ")
    )?.[1];
    const names = [...(list ?? "").matchAll(/`(\w+)`/g)].map(
      ([, name]) => name
    );
    expect(names.length).toBeGreaterThan(0);
    const functions: Record<string, unknown> = { ...rest, ...executionCommon };
    for (const name of names) expect(typeof functions[name]).toBe("function");
  });

  it("names the UI types that proposed types are", () => {
    const proposed = readFileSync(
      join(__dirname, "../api/agentic/proposed.ts"),
      "utf8"
    );
    const imported =
      /import type \{([^}]*)\} from "\.\.\/\.\.\/agentic\/types";/.exec(
        proposed
      )?.[1];
    const names = (imported ?? "")
      .split(",")
      .map((name) => name.trim())
      .filter((name) => name !== "");
    expect(names.length).toBeGreaterThan(0);
    const routes = sectionText("### Routes");
    for (const name of names) expect(routes).toContain(`\`${name}\``);
  });

  it("names the log containers and the transcript skip reasons", () => {
    const rows = new Map(sectionRows(5));
    for (const container of AGENT_RUN_CONTAINERS) {
      expect(rows.get("agentRunLogs")).toContain(`\`${container}\``);
    }
    for (const reason of Object.values(RECORDING_SKIP_REASONS)) {
      expect(rows.get("agentRunTranscript")).toContain(`\`${reason}\``);
    }
  });

  it("names the controller's run reasons and SKILL.md rules", () => {
    const text = sectionText("### Controller behaviour behind runs").replace(
      /\s+/g,
      " "
    );
    for (const name of [
      ...Object.values(WORKFLOW_RUN_REASONS),
      ...Object.values(VERIFICATION_REASONS),
      ...SKILL_FRONTMATTER_ALLOWED_FIELDS,
    ]) {
      expect(text).toContain(`\`${name}\``);
    }
    expect(text).toContain(`at most ${SKILL_NAME_MAX_LENGTH} characters`);
    expect(text).toContain(
      `at most ${SKILL_DESCRIPTION_MAX_LENGTH} characters`
    );
  });

  it("says where each backend ask goes", () => {
    const rows = sectionText("## 13. ")
      .split("\n")
      .filter((line) => /^\| (?!Ask |-)/.test(line))
      .map((line) =>
        line
          .slice(2, -2)
          .split(" | ")
          .map((cell) => cell.trim())
      );
    expect(rows.length).toBeGreaterThan(0);
    for (const [ask, why, where] of rows) {
      expect(ask).not.toBe("");
      expect(why).not.toBe("");
      // A name in backticks (meant to be a file or function of the Hub,
      // the controller or the harness; not checked further).
      expect(where).toMatch(/`[^`]+`/);
    }
  });

  it("maps every Provider type to a runtime provider id", () => {
    const text = sectionText("### Provider types");
    expect(
      tableRows(text)
        .map(([type]) => type)
        .sort()
    ).toEqual(Object.keys(PROVIDER_TYPES).sort());
    // The runtime ids a Model names while `providers` is off.
    for (const id of PROVIDER_CATALOG) expect(text).toContain(`\`${id}\``);
  });
});
