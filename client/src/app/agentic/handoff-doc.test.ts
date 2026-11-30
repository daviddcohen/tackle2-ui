import { readFileSync } from "fs";
import { join } from "path";

import { PROPOSED_AGENTIC_PATHS } from "@app/api/rest/agentic/paths";

import { capabilities } from "./capabilities";

// The hand-off doc has a table row per capability key (section 3) and per
// proposed route (section 5). These checks keep the doc and the code in step
// both ways: a new key or route needs a row, a removed one loses its row.
const doc = readFileSync(
  join(__dirname, "../../../../docs/agentic-handoff.md"),
  "utf8"
);

/** The table rows of one numbered `##` section, with their first cell. */
const sectionRows = (number: number) => {
  const start = doc.indexOf(`\n## ${number}. `);
  const end = doc.indexOf(`\n## ${number + 1}. `, start);
  if (start === -1 || end === -1) throw new Error(`no section ${number}`);
  const rows: [key: string, row: string][] = [];
  for (const line of doc.slice(start, end).split("\n")) {
    const key = /^\| `([^`]+)` +\|/.exec(line)?.[1];
    if (key != null) rows.push([key, line]);
  }
  return rows;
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
});
