import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";

import {
  Agent,
  MigrationPlan,
  ResolvePlanSkillsRequest,
  SkillsByStage,
  StageSkill,
} from "@app/agentic";
import {
  agenticError,
  defaultReply,
  recordAgenticWrites,
  stubAgentic,
} from "@app/test-config/agentic-stubs";
import { render, screen, waitFor, within } from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import { PlanWizard } from "./plan-wizard";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);

const planner = { id: "1", name: "Planner" };
const coder = { id: "2", name: "Code Migrator" };
const agents = [planner, coder].map((agent) => ({
  ...agent,
  model: { id: "m1", name: "Claude" },
  skills: [],
})) as unknown as Agent[];

const ejb = { id: "9", name: "EJB to CDI" };
const jakarta = { id: "1", name: "Jakarta namespaces" };
const checklist = { id: "13", name: "API checklist" };

const skill = (
  of: StageSkill["skill"],
  from: StageSkill["from"][0]
): StageSkill => ({
  skill: of,
  loadPolicy: "skill",
  from: [from],
  excluded: false,
});

/** Each stage gets its agent's skills, Code Migrator a collection's too. */
const resolve = ({ stages }: ResolvePlanSkillsRequest): SkillsByStage => ({
  stages: stages.map(({ agent }, index) => ({
    order: index + 1,
    name: "",
    agent: agent.id === planner.id ? planner : coder,
    skills:
      agent.id === planner.id
        ? [skill(checklist, { kind: "agent", agent: planner })]
        : [
            skill(ejb, { kind: "agent", agent: coder }),
            skill(jakarta, {
              kind: "collection",
              agent: coder,
              collection: { id: "1", name: "Java foundation" },
            }),
          ],
  })),
  everyStage: [],
});

const planWith = (
  excludedSkills: MigrationPlan["excludedSkills"],
  stageNames = ["Migrate"]
) =>
  ({
    id: "2",
    name: "Spring Boot to Quarkus",
    description: "",
    stages: stageNames.map((name, index) => ({
      id: name,
      name,
      agent: coder,
      instructions: "",
      requiresApproval: false,
      order: index + 1,
    })),
    excludedSkills,
    migrationPaths: [],
  }) as MigrationPlan;

describe("PlanWizard Skills step", () => {
  const button = (name: string | RegExp) =>
    screen.getByRole("button", { name });
  const includeBoxes = (name: string) =>
    screen.getAllByRole("checkbox", { name: new RegExp(`^Include ${name}`) });
  const excludedOnReview = () =>
    screen.getByText("Excluded skills").closest("dt")
      ?.nextElementSibling as HTMLElement;

  /** Opens an edit of `plan` at its Skills step. */
  const editSkills = async (
    plan: MigrationPlan,
    planSkillsResolve = resolve
  ) => {
    stubAgentic(server, {
      agents,
      models: [],
      plans: [plan],
      planSkillsResolve,
    });
    const writes = recordAgenticWrites(server, "plans", {
      update: defaultReply,
    });
    const user = userEvent.setup();
    const onClose = jest.fn();
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={queryClient}>
        <PlanWizard isOpen plan={plan} onClose={onClose} />
      </QueryClientProvider>
    );
    await user.click(button("Skills"));
    const save = async () => {
      await waitFor(() => expect(button("Save")).toBeEnabled());
      await user.click(button("Save"));
      await waitFor(() => expect(writes.update).toHaveLength(1));
      return writes.update[0];
    };
    return { user, onClose, save, queryClient };
  };

  it("leaves a skill out of every stage that gets it, says so, and saves it", async () => {
    const { user, save } = await editSkills(
      planWith([], ["Migrate", "Validate"])
    );
    expect(await screen.findByText("Stage 1: Migrate")).toBeVisible();
    const table = screen.getByRole("grid", { name: "Skills by stage" });
    expect(within(table).getByText("Stage 2: Validate")).toBeVisible();
    expect(
      within(table).getAllByRole("row", { name: /Jakarta namespaces/ })[0]
    ).toHaveTextContent("Collection: Java foundation");

    await user.click(includeBoxes("EJB to CDI")[0]);
    for (const box of includeBoxes("EJB to CDI")) {
      expect(box).not.toBeChecked();
    }
    expect(
      screen.getByText(
        "EJB to CDI excluded from stages 1 and 2. 1 skill excluded from this plan."
      )
    ).toHaveAttribute("aria-live", "polite");

    await user.click(button("Review"));
    expect(excludedOnReview()).toHaveTextContent(
      /^EJB to CDI \(stages 1 and 2\)$/
    );
    expect((await save()).excludedSkills).toEqual([{ id: ejb.id }]);
  });

  it("closes only the open popover on Escape, then the wizard", async () => {
    const profile = (id: number, name: string): StageSkill["from"][0] => ({
      kind: "targetProfile",
      targetProfile: { id, name },
      archetype: { id: 1, name: "Java EE" },
    });
    const profiles = [profile(1, "Quarkus"), profile(2, "Spring Boot")];
    const { user, onClose, queryClient } = await editSkills(
      planWith([]),
      () => ({
        stages: [
          {
            order: 1,
            name: "Migrate",
            agent: coder,
            skills: [{ ...skill(ejb, profiles[0]), from: profiles }],
          },
        ],
        everyStage: [],
      })
    );
    // PatternFly's modal hides a popover from the accessibility tree when an
    // answer renders the modal again while the popover opens.
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    await user.click(
      await screen.findByRole("button", { name: "2 target profiles" })
    );
    const popover = await screen.findByRole("dialog", {
      name: "Target profiles",
    });
    await user.keyboard("{Escape}");
    await waitFor(() => expect(popover).not.toBeInTheDocument());
    expect(onClose).not.toHaveBeenCalled();
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("includes a skill again", async () => {
    const { user, save } = await editSkills(planWith([ejb]));
    await waitFor(() =>
      expect(includeBoxes("EJB to CDI")[0]).not.toBeChecked()
    );
    await user.click(includeBoxes("EJB to CDI")[0]);
    await user.click(button("Review"));
    expect(screen.queryByText("Excluded skills")).toBeNull();
    expect((await save()).excludedSkills).toEqual([]);
  });

  it("keeps the excluded skills when a stage changes, except a skill that no stage gets any more", async () => {
    const retired = { id: "77", name: "Retired skill" };
    const { user, save } = await editSkills(planWith([ejb, retired]));
    await user.click(button("Stages"));
    await user.click(button("Add stage"));
    await user.type(
      screen.getByRole("textbox", { name: "Stage name" }),
      "Plan"
    );
    await waitFor(() => expect(button(/^Agent/)).toBeEnabled());
    await user.click(button(/^Agent/));
    await user.click(await screen.findByRole("option", { name: /Planner/ }));

    await user.click(button("Skills"));
    expect(await screen.findByText("Stage 2: Plan")).toBeVisible();
    expect(includeBoxes("EJB to CDI")[0]).not.toBeChecked();
    expect(includeBoxes("API checklist")[0]).toBeChecked();
    await user.click(button("Review"));
    expect(excludedOnReview()).toHaveTextContent(/^EJB to CDI \(stage 1\)$/);
    expect((await save()).excludedSkills).toEqual([{ id: ejb.id }]);
  });

  it("says that the skills could not be loaded, reads them again, and never blocks the save", async () => {
    const plan = planWith([ejb]);
    const { user, save } = await editSkills(plan);
    await screen.findAllByRole("checkbox", { name: /^Include/ });
    // Another draft: its skills are not known.
    stubAgentic(server, { planSkillsResolve: agenticError(400) });
    await user.click(button("Stages"));
    await user.click(button("Details of Stage 1: Migrate"));
    await user.click(button(/^Agent/));
    await user.click(await screen.findByRole("option", { name: /Planner/ }));
    await user.click(button("Skills"));
    expect(
      await screen.findByText("Skills could not be loaded")
    ).toBeInTheDocument();
    await user.click(button("Try again"));
    expect(
      await screen.findByText("Skills still could not be loaded")
    ).toBeInTheDocument();

    await user.click(button("Review"));
    expect(excludedOnReview()).toHaveTextContent("Unavailable");
    expect((await save()).excludedSkills).toEqual([{ id: ejb.id }]);
  });
});
