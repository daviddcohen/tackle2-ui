/** An application whose name is written like a tag, on the stage run page. */
import {
  bootMockApi,
  expect,
  hubRequest,
  main,
  spaNavigate,
  startWorkflowRun,
  test,
} from "../support";

test.describe("An application name like a tag", () => {
  test("an application's name is text in its link, whatever it holds", async ({
    page,
  }) => {
    // The status line is a translated string with a tag for the link: a name
    // written like that tag must neither end the link nor give it an address.
    const name = 'R&D <core></nameLink><nameLink to="https://example.com/">';
    await bootMockApi(page, { scenario: "configured" });
    expect(
      (
        await hubRequest(page, "POST", "/applications", {
          name,
          repository: { kind: "git", url: "https://github.com/example/rd" },
        })
      ).status
    ).toBe(201);
    const { body: applications } = await hubRequest<
      { id: number; name: string }[]
    >(page, "GET", "/applications");
    const applicationId = applications.find((it) => it.name === name)?.id;
    expect(applicationId, "the application's id").toBeDefined();
    const run = await startWorkflowRun(page, {
      planId: "java-ee-to-quarkus",
      applicationId: applicationId!,
    });
    await spaNavigate(
      page,
      `/plan-runs/${encodeURIComponent(run)}/stages/prepare-proposal`
    );
    const line = main(page).getByText(/^Application:/);
    await expect(line).toHaveText(`Application: ${name}`);
    await expect(line.getByRole("link")).toHaveCount(1);
    await expect(line.getByRole("link")).toHaveText(name);
    await expect(line.getByRole("link")).toHaveAttribute(
      "href",
      new RegExp(`^/applications/${applicationId}(\\?|$)`)
    );
  });
});
