import {
  bootMockApi,
  chooseRowPlan,
  dialog,
  excludeSkillsOnPlan,
  expect,
  main,
  planRunRow,
  runAndLand,
  spaNavigate,
  test,
} from "../support";

test("a skill excluded on the plan reads Excluded by plan in its next run", async ({
  page,
}) => {
  // Skill 8 is Containerization standards. A reload would reset the mock, so
  // the test stays in the app after it saves the plan.
  await bootMockApi(page);
  await excludeSkillsOnPlan(page, "legacy-java-runtime-modernization", ["8"]);

  await spaNavigate(page, "/applications/13?tab=migration");
  await main(page)
    .getByRole("button", { name: "Run migration plan", exact: true })
    .click();
  const runDialog = dialog(page, "Run migration plan");
  await chooseRowPlan(
    runDialog,
    "Branch Operations",
    "Legacy Java runtime modernization"
  );
  const [runName] = await runAndLand(runDialog);
  await planRunRow(page, runName)
    .getByRole("link", { name: runName, exact: true })
    .click();

  await page.getByRole("tab", { name: "Skills", exact: true }).click();
  await expect(
    main(page)
      .getByRole("row")
      .filter({ hasText: "Containerization standards" })
      .first()
  ).toContainText("Excluded by plan");
});
