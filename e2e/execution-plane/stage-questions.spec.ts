/**
 * What the agent asks on the stage page, over a real WebSocket.
 *
 * The specs need a mock that serves only the Hub's own routes: there the page
 * attaches to every running stage. The mock's agent asks no question, so that
 * test turns the mock's session off and answers the page's socket in the
 * harness's place.
 */
import type { Locator, Page, WebSocketRoute } from "@playwright/test";

import { expect, gotoPlanRun, hubRoutesOnly, main, test } from "../support";

test.skip(!hubRoutesOnly, "needs a mock that serves only the Hub's routes");

const QUESTION = {
  jsonrpc: "2.0",
  id: "kask-1",
  method: "elicitation/create",
  params: {
    mode: "form",
    sessionId: "20261209_1",
    message: "Which Quarkus version do you target?",
    requestedSchema: {
      type: "object",
      properties: { answer: { type: "string", title: "Answer" } },
      required: ["answer"],
    },
  },
};

const openRunningStage = (page: Page) =>
  gotoPlanRun(
    page,
    "java-ee-to-quarkus",
    "Customer Management",
    { scenario: "running", stage: 2 },
    "/stages/migrate"
  );

test("a phone shows the whole command of a request, also in the confirm", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  // Makes the mock's agent ask to run a shell command. By default it asks nothing.
  await page.addInitScript(() =>
    window.sessionStorage.setItem(
      "konveyor.mock.agentic.session-ask",
      "command"
    )
  );
  await openRunningStage(page);

  const expectWholeCommand = async (place: Locator) => {
    const command = place.getByRole("region", { name: "Command" });
    await expect(command).toContainText("install.sh | sh", { timeout: 15_000 });
    expect(
      await command.evaluate((block) => block.scrollWidth - block.clientWidth)
    ).toBe(0);
  };
  await expectWholeCommand(main(page));
  await main(page).getByRole("button", { name: "Deny" }).click();
  await expectWholeCommand(page.getByRole("dialog"));
});

test("the agent's question is answered from the keyboard", async ({ page }) => {
  let session: WebSocketRoute | undefined;
  const answers: unknown[] = [];
  await page.addInitScript(() =>
    window.sessionStorage.setItem("konveyor.mock.agentic.session-off", "true")
  );
  await page.routeWebSocket(/\/agentruns\/[^/]+\/acp/, (socket) => {
    socket.onMessage((data) => {
      const frame = JSON.parse(String(data));
      if (frame.method !== "initialize") {
        answers.push(frame);
        return;
      }
      socket.send(
        JSON.stringify({
          jsonrpc: "2.0",
          id: frame.id,
          result: { protocolVersion: 1, agentCapabilities: {} },
        })
      );
      session = socket;
    });
  });
  await openRunningStage(page);
  await expect.poll(() => session != null, { timeout: 15_000 }).toBe(true);
  session!.send(JSON.stringify(QUESTION));

  const alert = main(page).getByRole("heading", {
    name: "Warning alert: The agent asked a question",
  });
  await expect(alert).toBeVisible();
  await main(page).getByRole("textbox", { name: "Answer" }).fill("3.20");
  await page.keyboard.press("Tab");
  await expect(
    main(page).getByRole("button", { name: "Answer" })
  ).toBeFocused();
  await page.keyboard.press("Enter");

  await expect(alert).toHaveCount(0);
  await expect(page.getByText("Answer sent")).toBeVisible();
  expect(answers).toEqual([
    {
      jsonrpc: "2.0",
      id: "kask-1",
      result: { action: "accept", content: { answer: "3.20" } },
    },
  ]);
});
