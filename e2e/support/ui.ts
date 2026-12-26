/**
 * Locators and interactions shared across areas. Prefer roles and accessible
 * names; ids are used only for typeahead inputs, some of which keep
 * PatternFly's default name ("Type to filter").
 */
import type { Locator, Page } from "@playwright/test";

import { expect } from "./fixtures";
import {
  START_LABEL,
  readPlanRuns,
  recordWorkflowRunCreates,
} from "./mock-api";

// ── App shell ────────────────────────────────────────────────────────────────

export const main = (page: Page) => page.getByRole("main");

export const mainHeading = (page: Page) =>
  main(page).getByRole("heading", { level: 1 });

export const breadcrumb = (page: Page) =>
  page.getByRole("navigation", { name: "Breadcrumb", exact: true });

export const breadcrumbTitles = async (page: Page) =>
  (await breadcrumb(page).getByRole("listitem").allInnerTexts()).map((text) =>
    text.trim()
  );

/** The sidebar's Administration / Migration perspective toggle. */
export const perspectiveToggle = (page: Page) =>
  page.getByRole("button", { name: /, select persona$/ });

export const sidebar = (page: Page) =>
  page.getByRole("navigation", { name: "Nav", exact: true });

export const expectNavCurrent = async (page: Page, name: string) => {
  await expect(
    sidebar(page).getByRole("link", { name, exact: true })
  ).toHaveClass(/\bpf-m-current\b/);
};

/**
 * Waits for two animation frames: enough for React and PatternFly to apply a
 * state change that lands "a frame later" (e.g. an Escape handled by a popper
 * and then by the surrounding modal). Not a time-based sleep.
 */
export const nextFrames = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
      )
  );

export const errorBoundary = (page: Page) =>
  page.getByText("Oops! Something went wrong.");

export const toast = (page: Page, text: string | RegExp) =>
  page.locator(".pf-v6-c-alert-group").getByText(text);

export const dialog = (page: Page, name?: string | RegExp) =>
  page.getByRole("dialog", name == null ? undefined : { name });

/**
 * A labelled text field (input or textarea). Labels end with " *" when the
 * field is required, so match the label's start.
 */
export const field = (scope: Locator | Page, label: string) =>
  scope.getByRole("textbox", {
    name: new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`),
  });

/**
 * An agentic status (run, stage, migration, verification, configuration):
 * `IconedStatus` renders a Flex whose first item is the status `Icon`, and the
 * Flex text is the status label. Other `IconedStatus` cells (for example the
 * inventory Analysis column) match too, so always scope it to a cell or row,
 * or take `.first()` in `main` only on a run page, whose header status leads.
 */
export const AGENTIC_STATUS = ".pf-v6-l-flex:has(> div > .pf-v6-c-icon)";

/** Text that must never be rendered to a user. */
const BROKEN_TEXT = [
  /\bundefined\b/,
  /\bNaN\b/,
  /\[object Object\]/,
  /Invalid Date/,
  // raw i18n keys
  /\bagentic\.[a-zA-Z]+\.[a-zA-Z.]+/,
  /\b(terms|actions|message|sidebar|composed)\.[a-z][a-zA-Z]+\b/,
];

export const expectNoBrokenText = async (scope: Locator) => {
  const text = await scope.innerText();
  for (const pattern of BROKEN_TEXT)
    expect(text, `rendered text matched ${pattern}`).not.toMatch(pattern);
};

// ── Tables and toolbars ──────────────────────────────────────────────────────

export const dataRows = (page: Page) =>
  page
    .getByRole("grid")
    .or(page.getByRole("table"))
    .first()
    .locator("tbody tr");

export const rowByText = (page: Page, text: string | RegExp) =>
  dataRows(page).filter({ hasText: text });

/** Row kebab: ActionsColumn ("Actions for <name>") or OverflowActionMenu ("Row actions"). */
export const rowActions = (row: Locator) =>
  row.getByRole("button", { name: /^Actions for |^Row actions$/ });

export const openRowActions = async (page: Page, text: string | RegExp) => {
  await rowActions(rowByText(page, text)).click();
};

/** Name filter of a FilterToolbar search input. */
export const filterByName = async (page: Page, text: string) => {
  await expect(dialog(page)).toHaveCount(0);
  const input = page.getByPlaceholder(/filter by name/i);
  await input.fill(text);
  await input.press("Enter");
  // The applied filter shows up as a chip in the toolbar.
  await expect(
    page.locator(".pf-v6-c-label-group").getByText(text, { exact: true })
  ).toBeVisible();
};

// ── Selects ──────────────────────────────────────────────────────────────────

/** Single-select typeahead (TypeaheadSelect): options are role=option. */
export const pickTypeahead = async (
  page: Page,
  toggleId: string,
  option: string | RegExp
) => {
  await page.locator(`#${toggleId}-input`).click();
  await page.getByRole("option", { name: option }).first().click();
};

/** Multi-select with checkboxes (MultiSelect): options are role=menuitem. */
export const pickMulti = async (
  page: Page,
  toggleId: string,
  options: (string | RegExp)[]
) => {
  await page.locator(`#${toggleId}-input`).click();
  for (const option of options)
    await page.getByRole("menuitem", { name: option }).first().click();
  // Close the menu by clicking the toggle (Escape would also close a modal).
  await page.locator(`#${toggleId}-input`).click();
};

/**
 * Picks an option in the open PatternFly menu. While a Modal is open PF marks
 * every other <body> child aria-hidden, which hides popper menus from the
 * accessibility tree, so options are found by text inside the visible menu.
 */
export const pickMenuOption = async (page: Page, name: string | RegExp) => {
  await page
    .locator(".pf-v6-c-menu:visible")
    .getByText(name, { exact: typeof name === "string" })
    .click();
};

// ── Application inventory ────────────────────────────────────────────────────

export const inventoryRow = (page: Page, applicationName: string) =>
  page.getByRole("row", { name: new RegExp(applicationName) });

export const migrationCell = (page: Page, applicationName: string) =>
  inventoryRow(page, applicationName).locator('td[data-label="Migration"]');

export const waitForInventory = async (page: Page) => {
  await expect(
    page.getByRole("heading", { name: "Application inventory" })
  ).toBeVisible();
  await expect(
    page.getByRole("row", { name: /Select row/ }).first()
  ).toBeVisible();
};

/** Selects applications and opens the bulk "Run migration plan" dialog. */
export const openBulkRunMigration = async (
  page: Page,
  applicationNames: string[]
) => {
  for (const name of applicationNames)
    await inventoryRow(page, name).getByRole("checkbox").check();
  await page.getByRole("button", { name: "Application actions" }).click();
  await page.getByRole("menuitem", { name: "Run migration plan" }).click();
  const runDialog = dialog(page, "Run migration plan");
  await expect(runDialog).toBeVisible();
  return runDialog;
};

const escapeRegExp = (text: string) =>
  text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The applications table of the open Run migration plan dialog. */
export const runDialogTable = (runDialog: Locator) =>
  runDialog.getByRole("grid", { name: "Applications", exact: true });

/**
 * The menu in an application's row that chooses its migration plan. Its
 * text is the plan, or "Assign a plan".
 */
export const rowPlanMenu = (runDialog: Locator, application: string) =>
  runDialog.getByRole("button", {
    name: new RegExp(`^Migration plan for ${escapeRegExp(application)}: `),
  });

/** "Assign migration plan": the menu above the table, for the ticked rows. */
export const tickedPlanMenu = (runDialog: Locator) =>
  runDialog.getByRole("button", { name: "Assign migration plan", exact: true });

/** A plan in an open plan menu, which may say more under its name. */
const planOption = (page: Page, plan: string) =>
  page.getByRole("option").filter({
    has: page.locator(".pf-v6-c-menu__item-text", {
      hasText: new RegExp(`^${escapeRegExp(plan)}$`),
    }),
  });

/**
 * Chooses `plan` in `menu`. A plan the target profiles do not lead to is under
 * "Show all plans".
 */
const choosePlanIn = async (menu: Locator, plan: string) => {
  const page = menu.page();
  await menu.click();
  await expect(page.getByRole("option").first()).toBeVisible();
  const option = planOption(page, plan);
  if ((await option.count()) === 0)
    await page.getByRole("option", { name: "Show all plans" }).click();
  await option.click();
  await expect(menu).toHaveText(plan);
};

/** Chooses `plan` in an application's row. */
export const chooseRowPlan = (
  runDialog: Locator,
  application: string,
  plan: string
) => choosePlanIn(rowPlanMenu(runDialog, application), plan);

/** Selects `plan` on the first step for one application. */
export const selectPlan = (runDialog: Locator, plan: string) =>
  choosePlanIn(
    runDialog.getByRole("button", { name: /^Migration plan: / }),
    plan
  );

/** Picks `plan` for all applications, on the first step. */
export const choosePlanForAll = async (runDialog: Locator, plan: string) => {
  await runDialog
    .getByRole("button", { name: /^Assign one plan to all applications/ })
    .click();
  await planOption(runDialog.page(), plan).click();
};

/** Chooses `plan` for the ticked rows whose target profiles lead to it. */
export const chooseTickedPlan = async (runDialog: Locator, plan: string) => {
  await tickedPlanMenu(runDialog).click();
  await planOption(runDialog.page(), plan).click();
};

/** Next, on every step of the wizard before Review. */
export const runDialogNext = (runDialog: Locator) =>
  runDialog.getByRole("button", { name: "Next", exact: true });

/** Run, on the wizard's last step, Review. */
export const runDialogRun = (runDialog: Locator) =>
  runDialog.getByRole("button", { name: "Run", exact: true });

/** The wizard's steps, in its navigation. */
const runWizardStep = (runDialog: Locator, step: "Skills" | "Review") =>
  runDialog
    .getByRole("navigation", { name: "Wizard steps" })
    .getByRole("button", { name: step, exact: true });

/** The Skills step's section of `plan`, while it is open. */
const runPlanSection = (runDialog: Locator, plan: string) =>
  runDialog.getByRole("region", {
    name: new RegExp(`^${escapeRegExp(plan)}\\s*\\d+ applications?\\b`),
  });

/**
 * The Target profile menu of `plan` on the Skills step, shown where an
 * application reaches the plan by several target profiles.
 */
export const targetProfileMenu = (runDialog: Locator, plan: string) =>
  runPlanSection(runDialog, plan).getByRole("button", {
    name: /^Target profile: /,
  });

/**
 * The skills step's table of `plan`, or of the one plan the step shows:
 * what each stage of that plan's runs inherits.
 */
export const runSkillsTable = (runDialog: Locator, plan?: string) =>
  plan != null
    ? runDialog.getByRole("grid", {
        name: `Skills by stage, ${plan}`,
        exact: true,
      })
    : runDialog.getByRole("grid", { name: /^Skills by stage, / });

/** Review's table: each plan, its applications and its skills. */
export const runReviewTable = (runDialog: Locator) =>
  runDialog.getByRole("grid", { name: "Migration plans", exact: true });

/** From the first step, which several applications open on, to their table. */
export const goToRunApplications = async (runDialog: Locator) => {
  await runDialog
    .getByRole("radio", { name: "Assign plans by application" })
    .check();
  await runDialogNext(runDialog).click();
  await expect(runDialogTable(runDialog)).toBeVisible();
};

/** Presses Next on the step before Skills. */
export const goToRunSkills = async (runDialog: Locator) => {
  await runDialogNext(runDialog).click();
  await expect(runWizardStep(runDialog, "Skills")).toHaveAttribute(
    "aria-current",
    "step"
  );
};

/**
 * Presses Next until the wizard shows Review, with Run. From Skills or the
 * step before it. The wizard can have no Skills step.
 */
export const goToRunReview = async (runDialog: Locator) => {
  await expect(runDialogNext(runDialog)).toBeVisible();
  const skills = runWizardStep(runDialog, "Skills");
  if (
    (await skills.isVisible()) &&
    (await skills.getAttribute("aria-current")) !== "step"
  )
    await goToRunSkills(runDialog);
  await runDialogNext(runDialog).click();
  await expect(runDialogRun(runDialog)).toBeVisible();
};

/**
 * Goes on to Review, from whichever step the wizard shows, and presses Run:
 * the dialog closes and the page lands on the plan runs list. Returns the
 * start id (the start label's value on each run). `timeout`: how long the
 * runs may take to be created, for a start of many.
 */
export const startRuns = async (
  runDialog: Locator,
  { timeout }: { timeout?: number } = {}
) => {
  const page = runDialog.page();
  // Review shows Run, the steps before it Next: wait for one.
  const run = runDialogRun(runDialog);
  await expect(runDialogNext(runDialog).or(run)).toBeVisible();
  if (!(await run.isVisible())) await goToRunReview(runDialog);
  const creates = recordWorkflowRunCreates(page);
  await run.click();
  await expect(runDialog).toBeHidden({ timeout });
  await expect(page).toHaveURL(({ pathname }) => pathname === "/plan-runs");
  return creates[0].metadata.labels![START_LABEL];
};

/**
 * Presses Run and waits for the landing to list the started runs on its first
 * page. Resolves to their names.
 */
export const runAndLand = async (runDialog: Locator) => {
  const page = runDialog.page();
  const startId = await startRuns(runDialog);
  const names = (await readPlanRuns(page))
    .filter(({ startLabel }) => startLabel === startId)
    .map(({ name }) => name);
  for (const name of names) await expect(planRunRow(page, name)).toBeVisible();
  return names;
};

// ── Plan runs ────────────────────────────────────────────────────────────────

/** The plan runs table: the list, a plan's Runs tab, an application's Plan runs tab. */
export const planRunsTable = (page: Page) =>
  main(page).getByRole("grid", { name: "Plan runs", exact: true });

/** The rows of the plan runs table, one per run. */
export const planRunRows = (page: Page) =>
  planRunsTable(page)
    .locator("tbody tr")
    .filter({ has: page.locator('a[href^="/plan-runs/"]') });

/** The row of plan run `name` (its Name link). */
export const planRunRow = (page: Page, name: string) =>
  planRunsTable(page)
    .getByRole("row")
    .filter({ has: page.getByRole("link", { name, exact: true }) });

/** The Stages table of a plan run page. */
export const stagesTable = (page: Page) =>
  main(page).getByRole("grid", { name: "Stages", exact: true });

/** The row of a stage in the Stages table, by stage name (a link). */
export const stageRow = (page: Page, stage: string) =>
  stagesTable(page)
    .getByRole("row")
    .filter({ has: page.getByRole("gridcell", { name: stage, exact: true }) });

/** The status of a stage in the Stages table, by stage name. */
export const stageStatus = (page: Page, stage: string) =>
  stageRow(page, stage).locator(AGENTIC_STATUS);

/**
 * The decision button in the page's attention alert (not the confirm
 * dialog's): "Approve and continue", or "Approve" on the run's last stage.
 */
export const approveButton = (page: Page) =>
  main(page).getByRole("button", { name: /^Approve( and continue)?$/ });

/**
 * Approves from the attention alert: Approve always opens a confirm first,
 * whose title says what approving does.
 */
export const approveStage = async (page: Page) => {
  await approveButton(page).click();
  const confirm = page.getByRole("dialog");
  await expect(
    confirm.getByRole("heading", {
      name: /Approve and (start .+|complete the run)\?$/,
    })
  ).toBeVisible();
  await confirm
    .getByRole("button", { name: /^Approve( and continue)?$/ })
    .click();
  await expect(confirm).toHaveCount(0);
};
