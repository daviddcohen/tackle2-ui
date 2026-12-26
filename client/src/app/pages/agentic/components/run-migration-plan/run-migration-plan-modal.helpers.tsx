import * as React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw/http";
import { MemoryRouter } from "react-router";

import {
  Agent,
  ApplicationMigrationPath,
  ApplicationMigrationView,
  EntityRef,
  MigrationPlan,
  PlanRun,
  SkillsByStage,
} from "@app/agentic";
import { Ref } from "@app/api/models";
import { hub } from "@app/api/rest";
import { NotificationsContext } from "@app/components/NotificationsContext";
import {
  AgenticWriteReplies,
  recordAgenticWrites,
  stubAgentic,
} from "@app/test-config/agentic-stubs";
import { createLocationProbe } from "@app/test-config/location-probe";
import {
  act,
  createMockNotifications,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import {
  RunMigrationPlanOpenOptions,
  useRunMigrationPlanDialog,
} from "./run-migration-plan-dialog";

/** What the Run migration plan dialog's tests share: data, dialog, steps. */

export const migrator: Agent = {
  id: "migrator",
  name: "Migrator",
  description: "",
  model: { id: "claude", name: "Claude" },
  skills: [],
  prompt: "",
  capabilities: [],
  parameters: [],
};

export const plan: MigrationPlan = {
  id: "java-ee-to-quarkus",
  name: "Java EE to Quarkus",
  description: "",
  stages: [
    {
      id: "s1",
      name: "Migrate",
      agent: { id: migrator.id, name: migrator.name },
      instructions: "",
      requiresApproval: false,
      order: 1,
    },
  ],
};
export const planRef: EntityRef = { id: plan.id, name: plan.name };
export const springPlan: MigrationPlan = {
  ...plan,
  id: "spring-boot-3",
  name: "Spring Boot 3",
};
export const liftPlan: MigrationPlan = {
  ...plan,
  id: "java-lift-and-shift",
  name: "Java lift and shift",
};
export const liftRef: EntityRef = { id: liftPlan.id, name: liftPlan.name };

const linked = [{ id: 9, name: "Push", role: "source" }];
const git = (url: string) => ({ kind: "git", url, branch: "main" });

export const billing: Ref = { id: 1, name: "Billing" };
export const claimsIntake: Ref = { id: 3, name: "Claims Intake" };
export const claimsAdjuster: Ref = { id: 4, name: "Claims Adjuster" };
export const ledger: Ref = { id: 6, name: "Ledger" };

const javaEe = { id: 1, name: "Java EE" };
const legacyJava = { id: 3, name: "Legacy Java" };

/**
 * The inventory: one blocked application, one with a run in progress, two
 * on one repository (two spellings of its URL) and two alone.
 */
export const inventory = [
  {
    ...billing,
    repository: git("https://git.example.com/billing"),
    archetypes: [javaEe],
  },
  { id: 2, name: "Archive" },
  {
    ...claimsIntake,
    repository: git("https://git.example.com/claims-platform.git"),
    archetypes: [javaEe],
  },
  {
    ...claimsAdjuster,
    repository: git("https://Git.Example.com/Claims-Platform/"),
    archetypes: [javaEe, legacyJava],
  },
  { id: 5, name: "Orders", repository: git("https://git.example.com/orders") },
  {
    ...ledger,
    repository: git("https://git.example.com/ledger"),
    archetypes: [{ id: 5, name: "COBOL" }],
  },
].map((application) => ({ ...application, identities: linked }));

/** A run of Orders that has not ended, on its own branch. */
export const ordersRun: PlanRun = {
  name: "java-ee-to-quarkus-x7k2p",
  plan: planRef,
  application: { id: 5, name: "Orders" },
  status: "Running",
  targetBranch: "konveyor/earlier",
  createdAt: "2026-12-08T10:00:00Z",
  startedAt: "2026-12-08T10:00:00Z",
  stageRuns: [],
};

/** The plan's one stage gets one skill. */
export const planSkills: SkillsByStage = {
  stages: [
    {
      order: 1,
      name: "Migrate",
      agent: { id: migrator.id, name: migrator.name },
      skills: [
        {
          skill: { id: "jakarta", name: "Jakarta EE namespace migration" },
          loadPolicy: "skill",
          from: [
            {
              kind: "agent",
              agent: { id: migrator.id, name: migrator.name },
            },
          ],
          excluded: false,
        },
      ],
    },
  ],
  everyStage: [],
};

export const quarkus: ApplicationMigrationPath = {
  archetype: javaEe,
  targetProfile: { id: 11, name: "Quarkus 3.x" },
  plan: planRef,
};
const openJdk: ApplicationMigrationPath = {
  archetype: javaEe,
  targetProfile: { id: 12, name: "OpenJDK 21" },
  plan: liftRef,
};
const java8: ApplicationMigrationPath = {
  archetype: legacyJava,
  targetProfile: { id: 32, name: "Java 8" },
  plan: liftRef,
};

const view = (
  fields: Partial<ApplicationMigrationView> = {}
): ApplicationMigrationView => ({
  configured: true,
  preflight: "ready",
  intervention: "none",
  stages: [],
  migrationPaths: [],
  ...fields,
});

export const ownViews: Record<number, Partial<ApplicationMigrationView>> = {
  1: { migrationPaths: [quarkus] },
  3: { migrationPaths: [quarkus, openJdk] },
  4: { migrationPaths: [quarkus, openJdk, java8] },
  5: { migrationPaths: [quarkus] },
  6: { configured: false },
};

type StartReply = AgenticWriteReplies<"applicationMigrations">["start"];

/** Serves the Hub; returns the runs it is asked to start. */
export const serve = ({
  start,
  migrations = {},
}: {
  start?: StartReply;
  migrations?: Record<number, Partial<ApplicationMigrationView>>;
} = {}) => {
  server.use(
    http.get(hub`/applications`, () => HttpResponse.json(inventory)),
    http.get(hub`/identities`, () => HttpResponse.json([]))
  );
  stubAgentic(server, {
    plans: [plan, springPlan, liftPlan],
    agents: [migrator],
    planRuns: [ordersRun],
    planSkillsResolve: () => planSkills,
    applicationMigrations: Object.fromEntries(
      inventory.map(({ id }) => [id, view(migrations[id])])
    ),
  });
  return recordAgenticWrites(server, "applicationMigrations", {
    start: start ?? ((payload) => ({ name: `run-${payload.applicationId}` })),
  }).start;
};

/** Every plan was applied with kubectl: the list of plans has none of them. */
export const servePlansUnlisted = () =>
  server.use(
    http.get(hub`/agentic/workflows`, ({ request }) =>
      request.url.includes("filter=managed:true")
        ? HttpResponse.json([])
        : undefined
    )
  );

/** A page that opens the dialog as the application and plan pages do. */
export const DialogPage: React.FC<{
  /** Undefined: every application, as from a plan's page. */
  applications?: Ref[];
  options?: RunMigrationPlanOpenOptions;
}> = ({ applications, options }) => {
  const { open, modal } = useRunMigrationPlanDialog();
  return (
    <>
      {open != null && (
        <button onClick={() => open(applications, options)}>Open</button>
      )}
      {modal}
    </>
  );
};
export const openDialog = () => fireEvent.click(screen.getByText("Open"));

export const renderDialog = (
  applications: Ref[] | undefined,
  options?: RunMigrationPlanOpenOptions
) => {
  const { LocationProbe, location } = createLocationProbe();
  const notifications = createMockNotifications();
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <NotificationsContext.Provider value={notifications}>
        <MemoryRouter initialEntries={["/applications"]}>
          <DialogPage applications={applications} options={options} />
          <LocationProbe />
        </MemoryRouter>
      </NotificationsContext.Provider>
    </QueryClientProvider>
  );
  openDialog();
  /** Reads everything again, as the lists' polling does. */
  const refetch = () => act(() => queryClient.refetchQueries());
  return { location, notifications, queryClient, refetch };
};

export const dialog = () =>
  screen.getByRole("dialog", { name: "Run migration plan" });
export const table = () =>
  within(dialog()).getByRole("grid", { name: "Applications" });
export const rowNamed = (name: string) =>
  within(table())
    .getAllByRole("row")
    .find((row) => within(row).queryByText(name, { exact: true }) != null) ??
  (() => {
    throw new Error(`No row ${name}`);
  })();
export const checkboxOf = (name: string) =>
  within(rowNamed(name)).getByRole("checkbox");
export const branchField = () =>
  within(dialog()).getByRole("textbox", { name: /Target branch/ });
export const branchValue = () => (branchField() as HTMLInputElement).value;
export const nextButton = () =>
  within(dialog()).getByRole("button", { name: "Next" });
export const runButton = () =>
  within(dialog()).getByRole("button", { name: "Run" });
/** Next is aria-disabled, never disabled: it keeps focus and its reasons. */
export const expectNextEnabled = () =>
  expect(nextButton()).not.toHaveAttribute("aria-disabled", "true");
export const expectNextDisabled = () =>
  expect(nextButton()).toHaveAttribute("aria-disabled", "true");
export const expectRunEnabled = () =>
  expect(runButton()).not.toHaveAttribute("aria-disabled");
/** What a step says beside Next: what it waits on. */
export const footerLines = () =>
  [
    ...dialog().querySelectorAll(
      ".pf-v6-c-wizard__footer .pf-v6-c-helper-text__item"
    ),
  ].map((item) => item.textContent ?? "");
/** The label beside a row's name that says its status, if it has one. */
const statusLabel = (name: string) =>
  [...rowNamed(name).querySelectorAll<HTMLElement>(".pf-v6-c-label")].find(
    ({ textContent }) => textContent !== "Shared repository"
  );
export const statusOf = (name: string) => statusLabel(name)?.textContent;
/** A row's reason: the label of its status opens it in a popover. */
export const reasonOf = async (name: string) => {
  const trigger = within(statusLabel(name)!).getByRole("button");
  await userEvent.click(trigger);
  const popover = await screen.findByRole("dialog", {
    name: `Status of ${name}`,
  });
  const text = popover.textContent ?? "";
  await userEvent.click(trigger);
  await waitFor(() =>
    expect(
      screen.queryByRole("dialog", { name: `Status of ${name}` })
    ).toBeNull()
  );
  return text;
};
/** The menu of a row's migration plan. */
export const planMenu = (name: string) =>
  within(rowNamed(name)).getByRole("button", {
    name: new RegExp(`^Migration plan for ${name}`),
  });
/** Picks `option` in the open menu. */
export const pickOption = async (option: string) =>
  userEvent.click(
    await screen.findByRole("option", { name: new RegExp(`^${option}`) })
  );
/** Chooses a row's plan among those its menu opens on. */
export const choosePlan = async (name: string, planName: string) => {
  await userEvent.click(planMenu(name));
  await pickOption(planName);
};
/** Opens a plan's section of the Skills step. */
export const expandPlan = async (planName: string) => {
  const toggle = within(dialog()).getByRole("button", {
    name: new RegExp(`^${planName}`),
  });
  if (toggle.getAttribute("aria-expanded") !== "true") {
    await userEvent.click(toggle);
  }
};
export const rowNames = () =>
  [...table().querySelectorAll('td[data-label="Application"] > div')].map(
    ({ firstChild }) => firstChild?.textContent
  );

export const waitForRows = () =>
  screen.findByRole("grid", { name: "Applications" });

/** The first step's plan for one application. */
export const planSelect = () =>
  within(dialog()).getByRole("button", { name: /^Migration plan: / });
export const waitForPlanSelect = () =>
  within(dialog()).findByRole("button", { name: /^Migration plan: / });
/** Selects it among the plans the menu opens on. */
export const selectPlan = async (planName: string) => {
  await userEvent.click(await waitForPlanSelect());
  await pickOption(planName);
};

/** A choice of the first step, which several applications open on. */
export const planRadio = (name: "Assign plans" | "Assign one plan") =>
  within(dialog()).findByRole("radio", { name: new RegExp(`^${name}`) });
/** The first step's plan for all applications. */
export const planForAllMenu = () =>
  within(dialog()).getByRole("button", {
    name: /^Assign one plan to all applications/,
  });
/** Picks the plan for all, which chooses its radio. */
export const choosePlanForAll = async (planName: string) => {
  await planRadio("Assign one plan");
  await userEvent.click(planForAllMenu());
  await pickOption(planName);
};
/** From the first step to the applications, each with its own plan. */
export const toApplications = async () => {
  await userEvent.click(await planRadio("Assign plans"));
  await waitFor(expectNextEnabled);
  await userEvent.click(nextButton());
  return waitForRows();
};
/** The same where the plan is given: from a plan's page and on run again. */
export const toGivenApplications = async () => {
  await waitFor(expectNextEnabled);
  await userEvent.click(nextButton());
  return waitForRows();
};
/** The wizard's steps, in order. */
export const stepNames = () =>
  within(within(dialog()).getByRole("navigation", { name: "Wizard steps" }))
    .getAllByRole("button")
    .map(({ textContent }) => textContent);
export const waitForStep = (name: string) =>
  within(dialog()).findByRole("button", { name, current: "step" });

export const openBulkMenu = () =>
  userEvent.click(
    within(dialog()).getByRole("button", { name: "Selection options" })
  );
/** Picks `item` ("Select all (4 items)") in the bulk selector's menu. */
export const selectAll = async (item: string) => {
  await openBulkMenu();
  await userEvent.click(screen.getByRole("menuitem", { name: item }));
};

/** What Next asks while applications have no plan. */
export const planQuestion = () =>
  screen.queryByRole("dialog", { name: /no plan assigned$/ });

/** Next, once it is available, and past its question. */
const pressNext = async () => {
  await waitFor(expectNextEnabled);
  await userEvent.click(nextButton());
  const question = planQuestion();
  if (question != null) {
    await userEvent.click(
      within(question).getByRole("button", { name: /^Continue with/ })
    );
  }
};

/** From the step before Skills. */
export const toSkills = async () => {
  await pressNext();
  await waitForStep("Skills");
};

/** From the step before Review. */
export const toReview = async () => {
  await pressNext();
  await within(dialog()).findByRole("button", { name: "Run" });
};

/** On Review: Run, once it is available. */
const pressRun = async () => {
  await waitFor(expectRunEnabled);
  await userEvent.click(runButton());
};

/** From Skills: Review, then Run. */
export const runFromSkills = async () => {
  await toReview();
  await pressRun();
};

/** From the step before Skills, or before Review without it: Run. */
export const startRuns = async () => {
  await pressNext();
  if (within(dialog()).queryByRole("button", { name: "Run" }) == null) {
    await toReview();
  }
  await pressRun();
};

/** Ticks or clears `option` in a filter of the table, and closes its menu. */
export const toggleFilter = async (filter: string, option: string) => {
  const toggle = within(dialog()).getByRole("button", {
    name: new RegExp(`^${filter}`),
  });
  await userEvent.click(toggle);
  await userEvent.click(await screen.findByRole("checkbox", { name: option }));
  await userEvent.click(toggle);
};

/** The box of the skill every stage gets, of `planName` where several show. */
export const includeBox = async (planName?: string) => {
  const section =
    planName != null
      ? await within(dialog()).findByRole("grid", {
          name: `Skills by stage, ${planName}`,
        })
      : dialog();
  return within(section).findByRole("checkbox", {
    name: "Include Jakarta EE namespace migration",
  });
};

/** The Skills step's Target profile field, while one plan shows it. */
export const targetProfileField = () =>
  within(dialog()).getByRole("button", { name: /^Target profile/ });
