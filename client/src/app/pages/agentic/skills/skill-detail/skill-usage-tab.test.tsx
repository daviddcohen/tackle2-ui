import * as React from "react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";

import {
  AgentUse,
  Skill,
  SkillCollection,
  SkillPlacement,
  SkillPlan,
} from "@app/agentic";
import { Archetype } from "@app/api/models";
import { withCapabilities } from "@app/test-config/capabilities";
import { render, screen, within } from "@app/test-config/test-utils";

import { SkillUsageTab, SkillUsageTabProps } from "./skill-usage-tab";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);
jest.mock("react-router", () => jest.requireActual("react-router"));

const skill: Skill = {
  id: "13",
  name: "Secure coding checklist",
  description: "",
  loadPolicy: "skill",
  sourceType: "inline",
  associations: [
    { scope: "application", resource: { id: 3, name: "Billing" } },
    { scope: "targetProfile", resource: { id: 11, name: "Quarkus 3.x" } },
    {
      scope: "archetype",
      resource: { id: 1, name: "Spring Boot Application" },
    },
    { scope: "agent", resource: { id: "2", name: "Code Migrator" } },
  ],
} as Skill;

const archetypes = [
  {
    id: 1,
    name: "Spring Boot Application",
    profiles: [{ id: 11, name: "Quarkus 3.x" }],
  },
] as Archetype[];

const collections: SkillCollection[] = [
  {
    id: "1",
    name: "Java modernization foundation",
    description: "",
    skills: [{ id: "13", name: skill.name }],
  },
];

/** `isListed` is false for an agent that the Agents list leaves out. */
const agentUse = (name: string, isListed: boolean): AgentUse => ({
  id: name,
  name,
  modelIds: [],
  skillIds: ["13"],
  collectionIds: [],
  isListed,
});
const agentUses: AgentUse[] = [
  agentUse("Code Migrator", true),
  // This agent has the skill only through the collection.
  {
    ...agentUse("Java Code Migrator", true),
    skillIds: [],
    collectionIds: ["1"],
  },
];

/** A stage whose agent, Code Migrator, has the skill. */
const stage = (
  order: number,
  name: string,
  excluded = false
): SkillPlacement => ({
  stage: { order, name },
  from: [{ kind: "agent", agent: { id: "2", name: "Code Migrator" } }],
  excluded,
});

const plan = (name: string, ...placements: SkillPlacement[]): SkillPlan => ({
  plan: { id: name, name },
  placements,
});

/** "Plan 1" to "Plan {count}", one stage each. */
const numberedPlans = (count: number) =>
  Array.from({ length: count }, (_, index) =>
    plan(`Plan ${index + 1}`, stage(1, "Migrate"))
  );

/** What the page has read when the tab opens. */
const allReads = {
  skill,
  archetypes,
  agentUses: agentUses as AgentUse[] | undefined,
  collections,
  collectionsError: null as Error | null,
  onRetryCollections: jest.fn(),
  plans: [] as SkillPlan[] | undefined,
};

const renderTab = (reads: Partial<typeof allReads> = {}) => {
  const read = { ...allReads, ...reads };
  const props = {
    skill: read.skill,
    archetypesQuery: { archetypes: read.archetypes },
    agentUsesQuery: { agentUses: read.agentUses },
    collectionsQuery: {
      skillCollections: read.collections,
      fetchError: read.collectionsError,
      refetch: read.onRetryCollections,
    },
    plansQuery: { skillPlans: read.plans },
  } as unknown as SkillUsageTabProps;
  return render(
    <MemoryRouter>
      <SkillUsageTab {...props} />
    </MemoryRouter>
  );
};

const headings = () =>
  screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);

/** The value next to a term in "Attached to". */
const fact = (term: string) =>
  within(
    screen
      .getByText(term, { selector: "dt *" })
      .closest(".pf-v6-c-description-list__group") as HTMLElement
  ).getByRole("definition");

/** The text of each row of a table, without its header. */
const rowsOf = (table: HTMLElement) =>
  within(table)
    .getAllByRole("row")
    .slice(1)
    .map((row) => row.textContent);

const plansTable = () =>
  screen.getByRole("grid", { name: "Used in migration plans" });

describe("SkillUsageTab", () => {
  it("shows what the skill is attached to by type, each linked", () => {
    renderTab();

    expect(headings()).toEqual([
      "Attached to (4)",
      "In skill collections (1)",
      "Used in migration plans",
    ]);
    expect(
      screen.getByText(/^An agent can use this skill in every stage it runs\./)
    ).toBeInTheDocument();
    for (const [term, name, href] of [
      ["Agents", "Code Migrator", "/agents/2"],
      [
        "Archetypes",
        "Spring Boot Application",
        "/archetypes?ar%3AactiveItem=1",
      ],
      [
        "Target profiles",
        "Quarkus 3.x (Spring Boot Application)",
        "/archetypes/1/target-profiles#target-profile-11",
      ],
      ["Applications", "Billing", "/applications/3?tab=skills"],
    ]) {
      expect(within(fact(term)).getByRole("link", { name })).toHaveAttribute(
        "href",
        href
      );
    }
  });

  it("names agents made outside the UI, without a link", () => {
    renderTab({ agentUses: [...agentUses, agentUse("argo-migrator", false)] });

    expect(headings()[0]).toBe("Attached to (5)");
    expect(fact("Agents")).toHaveTextContent("argo-migrator");
    expect(within(fact("Agents")).getAllByRole("link")).toHaveLength(1);
  });

  it("does not say unattached when the agents could not be read", () => {
    const { unmount } = renderTab({
      skill: { ...skill, associations: [] },
      agentUses: undefined,
    });
    expect(
      screen.getByRole("region", { name: "Attached to" })
    ).toHaveTextContent("Unavailable");
    expect(screen.queryByText(/^This skill is not attached/)).toBeNull();
    unmount();

    renderTab({
      skill: attachedTo("archetype", archetypes),
      agentUses: undefined,
    });
    expect(fact("Agents")).toHaveTextContent("Unavailable");
  });

  /** Applications "App 1" to "App {count}". */
  const applications = (count: number) =>
    Array.from({ length: count }, (_, index) => ({
      id: index + 1,
      name: `App ${index + 1}`,
    }));

  const attachedTo = (
    scope: "archetype" | "application",
    resources: { id: number; name: string }[]
  ): Skill => ({
    ...skill,
    associations: resources.map((resource) => ({ scope, resource })),
  });

  it("opens the applications of its archetypes, each counted once", async () => {
    const both = [
      { ...archetypes[0], applications: applications(43) },
      { ...archetypes[0], id: 2, name: "Batch", applications: applications(1) },
    ];
    renderTab({ skill: attachedTo("archetype", both), archetypes: both });
    await userEvent.click(
      screen.getByRole("button", {
        name: "43 applications in these archetypes",
      })
    );
    expect(
      within(screen.getByRole("dialog", { name: "Applications" })).getByRole(
        "row",
        { name: "App 1 Spring Boot Application, Batch" }
      )
    ).toBeInTheDocument();
  });

  it("shows five of more than 30 applications, and all of them in a dialog", async () => {
    renderTab({ skill: attachedTo("application", applications(31)) });
    expect(within(fact("Applications")).getAllByRole("link")).toHaveLength(5);
    await userEvent.click(screen.getByRole("button", { name: "View all 31" }));
    expect(
      screen.getByRole("dialog", { name: "Applications" })
    ).toHaveAccessibleDescription("Attached to Secure coding checklist.");
  });

  it("says so when nothing uses the skill", () => {
    renderTab({ skill: { ...skill, associations: [] }, collections: [] });

    for (const sentence of [
      "This skill is not attached to an agent, archetype, target profile, or application.",
      "This skill is not in any skill collection.",
      "No agent, skill collection, or target profile gives this skill to a migration plan.",
    ]) {
      expect(screen.getByText(sentence)).toBeInTheDocument();
    }
  });

  it("never says unused for what could not be read", async () => {
    const onRetryCollections = jest.fn();
    renderTab({
      skill: { ...skill, associations: undefined },
      collections: [],
      collectionsError: new Error("skill collections: 500"),
      onRetryCollections,
      plans: undefined,
    });

    expect(screen.getAllByText("Unavailable")).toHaveLength(2);
    const table = screen.getByRole("grid", { name: "In skill collections" });
    expect(table).toHaveTextContent("skill collections: 500");
    await userEvent.click(
      within(table).getByRole("button", { name: "Try again" })
    );
    expect(onRetryCollections).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/^This skill is not/)).toBeNull();
    expect(screen.queryByText(/^No agent/)).toBeNull();
  });

  it("shows each collection with the agents that use it", () => {
    renderTab();

    const table = screen.getByRole("grid", { name: "In skill collections" });
    expect(rowsOf(table)).toEqual([
      "Java modernization foundationJava Code Migrator",
    ]);
    expect(
      within(table).getByRole("link", { name: "Java modernization foundation" })
    ).toHaveAttribute("href", "/skills/collections/1");
  });

  it("shows each stage that gets the skill, who runs it and from what", () => {
    renderTab({
      plans: [
        plan(
          "Spring Boot to Quarkus",
          {
            from: [
              {
                kind: "targetProfile",
                targetProfile: { id: 11, name: "Quarkus 3.x" },
                archetype: { id: 1, name: "Spring Boot Application" },
              },
            ],
            excluded: false,
          },
          stage(3, "", true),
          stage(2, "Migrate")
        ),
        // An archetype adds its skills to applications, not to a plan.
        plan("Archetype only", {
          from: [
            {
              kind: "archetype",
              archetype: { id: 1, name: "Spring Boot Application" },
            },
          ],
          excluded: false,
        }),
      ],
    });

    // Every row names its plan, for the stacked layout on a phone.
    expect(rowsOf(plansTable())).toEqual([
      "Spring Boot to QuarkusStage 2: MigrateRun by Code MigratorAgent: Code Migrator",
      "Spring Boot to QuarkusStage 3ExcludedRun by Code MigratorAgent: Code Migrator",
      "Spring Boot to QuarkusEvery stageTarget profile: Quarkus 3.x (Spring Boot Application)",
    ]);
  });

  it("without `hubScopeSkills`, still names the target profile that gives a plan the skill", () => {
    withCapabilities({ hubScopeSkills: false });
    renderTab({
      plans: [
        plan("Spring Boot to Quarkus", {
          from: [
            {
              kind: "targetProfile",
              targetProfile: { id: 11, name: "Quarkus 3.x" },
              archetype: { id: 1, name: "Spring Boot Application" },
            },
          ],
          excluded: false,
        }),
      ],
    });

    expect(
      screen.getByText("The stages of each migration plan that get this skill.")
    ).toBeInTheDocument();
    expect(rowsOf(plansTable())[0]).toMatch(/Target profile: Quarkus 3\.x/);
  });

  it("shows five plans, then the plans that exclude the skill, uncounted, and View all", async () => {
    renderTab({
      plans: [
        plan("Legacy plan", stage(1, "Assess", true), stage(2, "Move", true)),
        ...numberedPlans(12),
      ],
    });

    expect(headings()[2]).toBe("Used in migration plans (12)");
    const rows = rowsOf(plansTable());
    expect(rows).toHaveLength(6);
    expect(rows[4]).toMatch(/^Plan 5/);
    expect(rows[5]).toBe(
      "Legacy planExcludedNot counted. This plan excludes this skill, except where it is attached to an application."
    );

    await userEvent.click(screen.getByRole("button", { name: "View all 12" }));
    const dialog = screen.getByRole("dialog", { name: "Migration plans" });
    const dialogRows = rowsOf(
      within(dialog).getByRole("grid", { name: "Migration plans" })
    );
    expect(dialogRows).toHaveLength(10);
    expect(dialogRows.join()).not.toContain("Legacy plan");
  });

  it("counts nothing when every plan excludes the skill, and still lists them", () => {
    renderTab({ plans: [plan("Legacy plan", stage(1, "Assess", true))] });

    expect(headings()[2]).toBe("Used in migration plans");
    expect(rowsOf(plansTable())).toEqual([
      "Legacy planExcludedNot counted. This plan excludes this skill, except where it is attached to an application.",
    ]);
    expect(screen.queryByText(/^No agent/)).toBeNull();
  });
});
