/**
 * Administration > Model providers: what the page tests in
 * pages/administration/providers cannot show, across pages and reloads.
 */
import {
  dataRows,
  dialog,
  expect,
  expectHealthy,
  field,
  gotoWorld,
  main,
  pickTypeahead,
  rowByText,
  spaNavigate,
  test,
  toast,
} from "../support";

test("a Bedrock provider takes an AWS Access Key created on Credentials", async ({
  page,
}) => {
  await gotoWorld(page, "/identities", { role: "admin" });
  await main(page).getByRole("button", { name: "Create new" }).click();
  const credentialForm = dialog(page, "New credential");
  await field(credentialForm, "Name").fill("QA Bedrock key");
  await credentialForm
    .getByRole("button", { name: "Type select dropdown toggle" })
    .click();
  await page.getByRole("option", { name: "AWS Access Key" }).click();
  await field(credentialForm, "Access key ID").fill("AKIAQAEXAMPLE");
  await credentialForm
    .getByLabel(/^Secret access key/)
    .fill("qa-secret-access-key");
  await credentialForm.getByRole("button", { name: "submit" }).click();
  await expect(
    toast(page, "Credential QA Bedrock key was successfully created.")
  ).toBeVisible();

  // Within the app: a reload would drop the mock's new credential.
  await spaNavigate(page, "/providers");
  await main(page)
    .getByRole("button", { name: "Create model provider" })
    .click();
  await field(dialog(page), "Name").fill("QA Bedrock");
  await dialog(page)
    .getByRole("button", { name: /^Provider type: / })
    .click();
  await page.getByRole("option", { name: "Amazon Bedrock" }).click();
  await pickTypeahead(page, "provider-credential-select", "QA Bedrock key");
  const endpoint = field(dialog(page), "API endpoint");
  await endpoint.fill("https://bedrock-runtime.us-east-1.amazonaws.com");
  await expect(
    dialog(page).getByRole("button", { name: "Create", exact: true })
  ).toBeEnabled();
  // Enter submits the form.
  await endpoint.press("Enter");
  await expect(toast(page, "Model provider created")).toBeVisible();
  await expect(rowByText(page, "QA Bedrock")).toContainText("Amazon Bedrock");
});

test("a filter by status is kept across a reload", async ({
  page,
  diagnostics,
}) => {
  await gotoWorld(page, "/providers", { role: "admin" });
  await expect(dataRows(page)).toHaveCount(5);
  await page.getByRole("button", { name: "Name" }).first().click();
  await page.getByRole("menuitem", { name: "Status" }).click();
  await page.getByRole("combobox", { name: "Type to filter" }).click();
  await page.getByRole("menuitem", { name: "Unreachable" }).click();
  await expect(dataRows(page)).toHaveCount(1);
  await page.reload();
  await expect(dataRows(page)).toHaveCount(1);
  await expect(dataRows(page)).toContainText("Internal Code Models");
  expectHealthy(diagnostics);
});
