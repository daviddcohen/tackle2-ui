import userEvent from "@testing-library/user-event";
import { rest } from "msw";

import {
  createMockNotifications,
  screen,
  waitFor,
  within,
} from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import {
  archetype,
  mockUseHasSomeScopes,
  openRowAction,
  renderPage,
  resetMockState,
  serve,
} from "./target-profiles-page.helpers";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);
jest.mock("react-router-dom", () => jest.requireActual("react-router-dom"));
jest.mock("@app/Constants", () => ({
  ...jest.requireActual("@app/Constants"),
  isAgenticEnabled: true,
}));
jest.mock("@app/auth", () => ({
  ...jest.requireActual("@app/auth"),
  useHasSomeScopes: (scopes: string[]) => mockUseHasSomeScopes(scopes),
}));

beforeEach(resetMockState);

describe("TargetProfilesPage: delete target profile", () => {
  it("names the profile and its skills consequence, then confirms with a toast", async () => {
    const notifications = createMockNotifications();
    const updated = jest.fn();
    serve();
    server.use(
      rest.put("/hub/archetypes/1", async (req, res, ctx) => {
        updated(await req.json());
        return res(ctx.status(204));
      })
    );
    renderPage(undefined, notifications);

    const dialog = await openRowAction("OpenShift lift and shift", "Delete");
    expect(
      within(dialog).getByRole("heading", { name: "Delete target profile?" })
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText(
        "OpenShift lift and shift will be deleted. The skill attached to it is not deleted, but agents no longer get it from this target profile. This action cannot be undone."
      )
    ).toBeInTheDocument();

    await userEvent.click(
      within(dialog).getByRole("button", { name: "Delete" })
    );
    await waitFor(() =>
      expect(updated).toHaveBeenCalledWith(
        expect.objectContaining({ profiles: [archetype.profiles![0]] })
      )
    );
    await waitFor(() =>
      expect(notifications.pushNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Target profile OpenShift lift and shift deleted",
        })
      )
    );
  });

  it("moves focus to Create target profile once the row is gone", async () => {
    let current = archetype;
    serve({
      archetypeResolver: (_req, res, ctx) => res(ctx.json(current)),
    });
    server.use(
      rest.put("/hub/archetypes/1", async (req, res, ctx) => {
        current = await req.json();
        return res(ctx.status(204));
      })
    );
    renderPage();

    const dialog = await openRowAction("OpenShift lift and shift", "Delete");
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Delete" })
    );

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() =>
      expect(
        screen.queryByRole("cell", { name: "OpenShift lift and shift" })
      ).toBeNull()
    );
    expect(
      screen.getByRole("button", { name: "Create target profile" })
    ).toHaveFocus();
  });

  it("says the archetype's applications can no longer run the profile's plan on it", async () => {
    serve({ skillList: [] });
    renderPage();

    const dialog = await openRowAction("Quarkus 3.x", "Delete");
    expect(
      within(dialog).getByText(
        "Quarkus 3.x will be deleted, and applications in Java EE Application can no longer run Java EE to Quarkus on it. This action cannot be undone."
      )
    ).toBeInTheDocument();
  });

  it("names the plan and the skills consequence together", async () => {
    serve();
    renderPage();

    const dialog = await openRowAction("Quarkus 3.x", "Delete");
    expect(
      within(dialog).getByText(
        "Quarkus 3.x will be deleted, and applications in Java EE Application can no longer run Java EE to Quarkus on it. The 2 skills attached to it are not deleted, but agents no longer get them from this target profile. This action cannot be undone."
      )
    ).toBeInTheDocument();
  });

  it("omits the skills sentence when the profile has no skills", async () => {
    serve({ skillList: [] });
    renderPage();

    const dialog = await openRowAction("OpenShift lift and shift", "Delete");
    expect(
      within(dialog).getByText(
        "OpenShift lift and shift will be deleted. This action cannot be undone."
      )
    ).toBeInTheDocument();
  });
});
