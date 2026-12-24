import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";

import { SkillsByStage, StageSkill } from "@app/agentic";
import { render, screen } from "@app/test-config/test-utils";

import {
  isPlanExcludedRow,
  planExcludedSkillIds,
  withRunExclusions,
} from "./run-migration-plan/run-exclusions";
import { StageSkillsTable, StageSkillsTableProps } from "./stage-skills-table";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);

const javaCoder = { id: "7", name: "Java Code Migrator" };
const proposer = { id: "1", name: "Migration Proposal Agent" };
const foundation = { id: "c1", name: "Java modernization foundation" };
const javaEE = { id: 1, name: "Java EE Application" };
const quarkus = { id: 11, name: "Quarkus 3.x" };
const jakarta = { id: "3", name: "Jakarta EE namespace migration" };

/** Two stages, given out of order, and the Every stage groups of two applications. */
const runSkills: SkillsByStage = {
  stages: [
    {
      order: 2,
      name: "Migrate",
      agent: javaCoder,
      stageId: "sr2",
      skills: [
        {
          skill: { id: "20", name: "Spring Boot to Quarkus migration" },
          loadPolicy: "skill",
          from: [
            { kind: "collection", agent: javaCoder, collection: foundation },
          ],
          excluded: true,
        },
        {
          skill: jakarta,
          loadPolicy: "skill",
          from: [
            { kind: "collection", agent: javaCoder, collection: foundation },
          ],
          excluded: false,
        },
        {
          skill: { id: "10", name: "Incremental transformation workflow" },
          loadPolicy: "rule",
          from: [{ kind: "agent", agent: javaCoder }],
          excluded: false,
        },
      ],
    },
    {
      order: 1,
      name: "Prepare proposal",
      agent: proposer,
      stageId: "sr1",
      skills: [
        {
          skill: { id: "4", name: "API compatibility checklist" },
          loadPolicy: "skill",
          from: [{ kind: "agent", agent: proposer }],
          excluded: false,
        },
      ],
    },
  ],
  everyStage: [
    {
      application: { id: 3, name: "Claims Processing" },
      skills: [
        // Also in stage 2: shown in both groups.
        {
          skill: jakarta,
          loadPolicy: "skill",
          from: [
            { kind: "archetype", archetype: javaEE },
            {
              kind: "targetProfile",
              targetProfile: quarkus,
              archetype: javaEE,
            },
          ],
          excluded: false,
        },
        {
          skill: { id: "8", name: "EJB to CDI conversion patterns" },
          loadPolicy: "skill",
          from: [
            {
              kind: "application",
              application: { id: 3, name: "Claims Processing" },
            },
          ],
          excluded: false,
        },
      ],
    },
    { application: { id: 4, name: "Underwriting Workbench" }, skills: [] },
  ],
};

/** A run on one application keeps that application's own group. */
const oneApplication: SkillsByStage = {
  stages: runSkills.stages,
  everyStage: [runSkills.everyStage[0]],
};

const renderTable = (props: Partial<StageSkillsTableProps> = {}) =>
  render(
    <MemoryRouter>
      <StageSkillsTable
        skills={oneApplication}
        context="run"
        aria-label="Skills by stage"
        hasLinks
        {...props}
      />
    </MemoryRouter>
  );

/** The bold title in each group's row header. */
const groupTitles = () =>
  screen
    .getAllByRole("rowheader")
    .map((header) => header.querySelector('[id^="simple-node"]')?.textContent);

/**
 * The visible cells of each row under the column headers (the group rows
 * have one wide header cell).
 */
const visibleRows = () =>
  (screen.getAllByRole("row") as HTMLTableRowElement[])
    .slice(1)
    .filter((row) => !row.hidden)
    .map((row) =>
      Array.from(row.cells)
        .map((cell) => cell.textContent)
        .filter((text) => text !== "")
    );

describe("StageSkillsTable", () => {
  it("lists the stages in order, then the application's Every stage, with aligned skill rows", () => {
    renderTable();

    expect(
      screen.getAllByRole("columnheader").map((header) => header.textContent)
    ).toEqual(["Row expansion", "Skill", "From", "How agents use it"]);
    expect(groupTitles()).toEqual([
      "Stage 1: Prepare proposal",
      "Stage 2: Migrate",
      "Every stage",
    ]);
    expect(visibleRows()).toEqual([
      ["Stage 1: Prepare proposal"],
      [
        "API compatibility checklist",
        "Agent: Migration Proposal Agent",
        "Available when needed",
      ],
      ["Stage 2: Migrate"],
      // Sorted by name; the excluded one says so in the last column.
      [
        "Incremental transformation workflow",
        "Agent: Java Code Migrator",
        "Always followed",
      ],
      [
        "Jakarta EE namespace migration",
        "Collection: Java modernization foundation",
        "Available when needed",
      ],
      [
        "Spring Boot to Quarkus migration",
        "Collection: Java modernization foundation",
        "Excluded",
      ],
      ["Every stage"],
      // The application's own skill names it in From.
      [
        "EJB to CDI conversion patterns",
        "Application: Claims Processing",
        "Available when needed",
      ],
      [
        "Jakarta EE namespace migration",
        "Archetype: Java EE ApplicationTarget profile: Quarkus 3.x (Java EE Application)",
        "Available when needed",
      ],
    ]);
  });

  it("links names where they are edited", () => {
    renderTable();
    expect(
      screen.getByRole("link", { name: "API compatibility checklist" })
    ).toHaveAttribute("href", "/skills/4");
    // An agent origin links to the agent.
    expect(
      screen.getAllByRole("link", { name: "Java Code Migrator" })[0]
    ).toHaveAttribute("href", "/agents/7");
    // An application origin links to the application's Skills tab.
    expect(
      screen.getByRole("link", { name: "Claims Processing" })
    ).toHaveAttribute("href", "/applications/3?tab=skills");
    expect(
      screen.getByRole("link", { name: "Java EE Application" })
    ).toHaveAttribute("href", "/archetypes?ar%3AactiveItem=1");
    // Only the profile name is the link; its archetype follows as text.
    const profile = screen.getByRole("link", { name: "Quarkus 3.x" });
    expect(profile).toHaveAttribute(
      "href",
      "/archetypes/1/target-profiles#target-profile-11"
    );
    expect(profile.closest("td")).toHaveTextContent(
      "Target profile: Quarkus 3.x (Java EE Application)"
    );
  });

  it("filters to one stage and one application's Every stage group", () => {
    renderTable({
      skills: runSkills,
      filter: { stageId: "sr2", applicationId: 4 },
    });
    expect(groupTitles()).toEqual(["Stage 2: Migrate", "Every stage"]);
    expect(visibleRows().map(([first]) => first)).toEqual([
      "Stage 2: Migrate",
      "Incremental transformation workflow",
      "Jakarta EE namespace migration",
      "Spring Boot to Quarkus migration",
      "Every stage",
      "No skills",
    ]);
  });

  it("adds an Include checkbox per row that names its stage", async () => {
    const onChange = jest.fn();
    renderTable({ hasLinks: false, include: { onChange } });

    expect(screen.getAllByRole("columnheader")[1]).toHaveTextContent("Include");
    const excluded = screen.getByRole("checkbox", {
      name: "Include Spring Boot to Quarkus migration in stage 2",
    });
    expect(excluded).not.toBeChecked();
    await userEvent.click(excluded);
    expect(onChange).toHaveBeenLastCalledWith(
      { id: "20", name: "Spring Boot to Quarkus migration" },
      true
    );

    const everyStage = screen.getByRole("checkbox", {
      name: "Include Jakarta EE namespace migration in every stage",
    });
    expect(everyStage).toBeChecked();
    await userEvent.click(everyStage);
    expect(onChange).toHaveBeenLastCalledWith(jakarta, false);

    // A plan cannot exclude a skill attached to the application itself.
    expect(
      screen.getByRole("checkbox", {
        name: "Include EJB to CDI conversion patterns in every stage",
      })
    ).toBeDisabled();
  });

  it("takes the caller's lock rule and excluded label for each row", async () => {
    const onChange = jest.fn();
    const isLocked = (entry: StageSkill) => entry.skill.id === "20";
    renderTable({
      hasLinks: false,
      include: { onChange, isLocked },
      excludedLabel: (entry) =>
        isLocked(entry)
          ? {
              text: "Excluded by plan",
              tooltip: "Edit the plan to include it.",
            }
          : undefined,
    });

    const locked = screen.getByRole("checkbox", {
      name: "Include Spring Boot to Quarkus migration in stage 2",
    });
    expect(locked).toBeDisabled();
    expect(locked).not.toBeChecked();
    expect(locked).toHaveAccessibleDescription(
      "Excluded by plan Edit the plan to include it."
    );
    await userEvent.hover(screen.getByText("Excluded by plan"));
    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      "Edit the plan to include it."
    );
    // The rule replaces the default: an application's own skill can change.
    const own = screen.getByRole("checkbox", {
      name: "Include EJB to CDI conversion patterns in every stage",
    });
    expect(own).toBeEnabled();
    await userEvent.click(own);
    expect(onChange).toHaveBeenLastCalledWith(
      { id: "8", name: "EJB to CDI conversion patterns" },
      false
    );
  });

  it("shows the load error with Try again", async () => {
    const onRetry = jest.fn();
    renderTable({ isError: true, onRetry });
    expect(screen.getByText("Skills could not be loaded")).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("grid")).toBeNull();
  });

  it("says Unavailable when the server does not report skills", () => {
    renderTable({
      skills: undefined,
      unavailableText: "This server does not report the skills of a run yet.",
    });
    expect(screen.getByText("Unavailable")).toBeVisible();
    expect(
      screen.getByText("This server does not report the skills of a run yet.")
    ).toBeVisible();
  });
});

const pci = { id: "30", name: "PCI DSS cardholder data controls" };
const ejb = { id: "8", name: "EJB to CDI conversion patterns" };
const application = (id: number, name: string) => ({
  kind: "application" as const,
  application: { id, name },
});
const archetypeOrigin = { kind: "archetype" as const, archetype: javaEE };
const skillEntry = (
  skill: StageSkill["skill"],
  from: StageSkill["from"],
  excluded = false
): StageSkill => ({ skill, loadPolicy: "skill", from, excluded });

/** Three applications: Jakarta for all, EJB for one, PCI attached to two. */
const severalApplications: SkillsByStage = {
  stages: [runSkills.stages[1]],
  everyStage: [
    {
      application: { id: 3, name: "Claims Processing" },
      skills: [
        skillEntry(jakarta, [archetypeOrigin]),
        skillEntry(ejb, [application(3, "Claims Processing")]),
        skillEntry(pci, [application(3, "Claims Processing")]),
      ],
    },
    {
      application: { id: 4, name: "Underwriting Workbench" },
      skills: [
        skillEntry(jakarta, [archetypeOrigin]),
        skillEntry(pci, [application(4, "Underwriting Workbench")]),
      ],
    },
    {
      application: { id: 5, name: "Policy Admin" },
      skills: [
        skillEntry(jakarta, [
          archetypeOrigin,
          { kind: "targetProfile", targetProfile: quarkus, archetype: javaEE },
        ]),
      ],
    },
  ],
};

describe("StageSkillsTable with several applications", () => {
  it("lists each skill once in one Every stage group, with how many applications get it", () => {
    renderTable({ skills: severalApplications });
    expect(groupTitles()).toEqual(["Stage 1: Prepare proposal", "Every stage"]);
    expect(visibleRows().slice(2)).toEqual([
      ["Every stage"],
      // One application: its name, linked.
      [
        "EJB to CDI conversion patterns1 of 3 applications",
        "Application: Claims Processing",
        "Available when needed",
      ],
      // Every application gets it: no count.
      [
        "Jakarta EE namespace migration",
        "Archetype: Java EE ApplicationTarget profile: Quarkus 3.x (Java EE Application)",
        "Available when needed",
      ],
      // Several applications: the count says how many.
      [
        "PCI DSS cardholder data controls2 of 3 applications",
        "Applications",
        "Available when needed",
      ],
    ]);
    expect(
      screen.getByRole("link", { name: "Claims Processing" })
    ).toHaveAttribute("href", "/applications/3?tab=skills");
  });

  describe("a skill the plan excludes and one application attaches", () => {
    // The Run dialog's rules: the plan cannot exclude an application's own
    // skill, the run can.
    const planResolution: SkillsByStage = {
      stages: [],
      everyStage: [
        {
          application: { id: 3, name: "Claims Processing" },
          skills: [skillEntry(pci, [archetypeOrigin], true)],
        },
        {
          application: { id: 4, name: "Underwriting Workbench" },
          skills: [
            skillEntry(pci, [
              archetypeOrigin,
              application(4, "Underwriting Workbench"),
            ]),
          ],
        },
      ],
    };
    const isPlanExcluded = isPlanExcludedRow(
      planExcludedSkillIds(planResolution)
    );
    const renderRun = (excludedIds: string[]) =>
      renderTable({
        skills: {
          ...withRunExclusions(planResolution, excludedIds),
          stages: runSkills.stages.slice(1),
        },
        hasLinks: false,
        include: {
          onChange: jest.fn(),
          isLocked: isPlanExcluded,
          label: (skill) => `Include ${skill.name} in this run`,
        },
        excludedLabel: (entry) => ({
          text: isPlanExcluded(entry)
            ? "Excluded by plan"
            : "Excluded for this run",
        }),
      });
    const pciBoxes = () =>
      screen.getAllByRole("checkbox", {
        name: "Include PCI DSS cardholder data controls in this run",
      });

    it("reads as two rows, the plan's locked", () => {
      renderRun([]);
      const [excluded, included] = pciBoxes();
      expect(excluded).toBeDisabled();
      expect(excluded.closest("tr")).toHaveTextContent(
        "1 of 2 applicationsArchetype: Java EE ApplicationExcluded by plan"
      );
      expect(included).toBeEnabled();
      expect(included).toBeChecked();
      expect(included.closest("tr")).toHaveTextContent(
        "Application: Underwriting Workbench"
      );
    });

    it("cleared for the run, reads as the run's exclusion and can be undone", () => {
      renderRun([pci.id]);
      const [box] = pciBoxes();
      expect(pciBoxes()).toHaveLength(1);
      expect(box).toBeEnabled();
      expect(box).not.toBeChecked();
      expect(box.closest("tr")).toHaveTextContent("Excluded for this run");
      expect(screen.queryByText("Excluded by plan")).toBeNull();
    });
  });
});
