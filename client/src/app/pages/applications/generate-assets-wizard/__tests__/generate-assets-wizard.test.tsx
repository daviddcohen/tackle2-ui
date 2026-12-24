import { useState } from "react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw/http";

import { NotificationsContext } from "@app/components/NotificationsContext";
import {
  createMockNotifications,
  render,
  screen,
  waitFor,
} from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import { DecoratedApplication } from "../../useDecoratedApplications";
import { GenerateAssetsWizard } from "../generate-assets-wizard";

const generator = {
  id: 10,
  name: "Manifests",
  params: { type: "object", properties: { region: { type: "string" } } },
};

const application = {
  id: 1,
  name: "Customer Management",
  isReadyForGenerateAssets: true,
  direct: {
    archetypes: [
      {
        id: 1,
        name: "Java EE Application",
        profiles: [{ id: 11, name: "Quarkus 3.x", generators: [generator] }],
      },
    ],
  },
} as unknown as DecoratedApplication;

/** A page that closes the wizard when it asks to be closed. */
const Page = () => {
  const [isOpen, setIsOpen] = useState(true);
  return (
    <GenerateAssetsWizard
      isOpen={isOpen}
      application={application}
      onClose={() => setIsOpen(false)}
    />
  );
};

const press = async (name: string) => {
  const button = await screen.findByRole("button", { name });
  await waitFor(() => expect(button).toBeEnabled());
  await userEvent.click(button);
};

describe("GenerateAssetsWizard", () => {
  it("keeps what was typed when the task is refused, and closes once it is taken", async () => {
    server.use(
      http.get("/hub/generators", () => HttpResponse.json([generator])),
      http.post("/hub/tasks", () => HttpResponse.json({}, { status: 404 }))
    );
    const notifications = createMockNotifications();
    render(
      <NotificationsContext.Provider value={notifications}>
        <Page />
      </NotificationsContext.Provider>
    );
    await userEvent.click(await screen.findByRole("radio"));
    await press("actions.next");
    await userEvent.type(await screen.findByRole("textbox"), "eu-west");
    await press("actions.next");
    await press("actions.next");
    await press("actions.generateAssets");
    await waitFor(() =>
      expect(notifications.pushNotification).toHaveBeenCalledWith(
        expect.objectContaining({ variant: "danger" })
      )
    );
    await press("actions.back");
    await press("actions.back");
    expect(await screen.findByRole("textbox")).toHaveValue("eu-west");

    server.use(
      http.post("/hub/tasks", () =>
        HttpResponse.json({ id: 7 }, { status: 201 })
      )
    );
    await press("actions.next");
    await press("actions.next");
    await press("actions.generateAssets");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});
