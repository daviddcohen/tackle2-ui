import { QueryClient } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import { rest } from "msw";

import { ARCHETYPE_QUERY_KEY } from "@app/queries/archetypes";
import {
  act,
  createMockNotifications,
  screen,
  waitFor,
  within,
} from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import {
  archetype,
  kebab,
  mockUseHasSomeScopes,
  openRowAction,
  renderPage,
  resetMockState,
  row,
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

describe("TargetProfilesPage: row modals", () => {
  it.each([
    ["Rename", "Rename target profile"],
    ["Manage generators", "Manage generators for OpenShift lift and shift"],
    ["Assign analysis profile", "Assign analysis profile"],
    ["Assign migration plan", "Assign migration plan"],
    [
      "Manage skills",
      "Manage skills for OpenShift lift and shift (Java EE Application)",
    ],
    // The shared confirm dialog has a generic name.
    ["Delete", "Confirm dialog"],
  ])(
    "%s returns focus to the row's kebab on Cancel and Escape",
    async (action, title) => {
      serve();
      server.use(
        rest.get("/hub/generators", (_req, res, ctx) => res(ctx.json([]))),
        rest.get("/hub/analysis/profiles", (_req, res, ctx) =>
          res(ctx.json([]))
        )
      );
      renderPage();

      const toggle = await kebab("OpenShift lift and shift");
      const dialog = await openRowAction("OpenShift lift and shift", action);
      expect(dialog).toHaveAccessibleName(title);
      // The footer's Cancel, or its Close when nothing can be saved.
      await userEvent.click(
        within(dialog).getByText(/^(Cancel|Close)$/, { selector: "button *" })
      );
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      await waitFor(() => expect(toggle).toHaveFocus());

      await openRowAction("OpenShift lift and shift", action);
      await userEvent.keyboard("{Escape}");
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      await waitFor(() => expect(toggle).toHaveFocus());
    }
  );

  it("updates the row after Manage generators saves, and returns focus", async () => {
    let current = archetype;
    serve({
      archetypeResolver: (_req, res, ctx) => res(ctx.json(current)),
    });
    server.use(
      rest.get("/hub/generators", (_req, res, ctx) =>
        res(
          ctx.json([
            { id: 1, name: "Container build assets" },
            { id: 2, name: "OpenShift manifests" },
          ])
        )
      ),
      rest.put("/hub/archetypes/1", async (req, res, ctx) => {
        current = await req.json();
        return res(ctx.status(204));
      })
    );
    const notifications = createMockNotifications();
    renderPage(undefined, notifications);

    const toggle = await kebab("OpenShift lift and shift");
    const dialog = await openRowAction(
      "OpenShift lift and shift",
      "Manage generators"
    );
    await userEvent.click(
      await within(dialog).findByText("Container build assets")
    );
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Add selected" })
    );
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(notifications.pushNotification).toHaveBeenCalledWith({
      title: "Generators for OpenShift lift and shift updated",
      variant: "success",
    });
    expect(
      await within(await row("OpenShift lift and shift")).findByText(
        "Container build assets"
      )
    ).toBeInTheDocument();
    await waitFor(() => expect(toggle).toHaveFocus());
  });

  it("closes a row modal whose profile was deleted meanwhile, without saving", async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    let current = archetype;
    serve({
      archetypeResolver: (_req, res, ctx) => res(ctx.json(current)),
    });
    const saved = jest.fn();
    server.use(
      rest.put("/hub/archetypes/1", async (req, res, ctx) => {
        saved(await req.json());
        return res(ctx.status(204));
      })
    );
    const notifications = createMockNotifications();
    renderPage(undefined, notifications, queryClient);

    const dialog = await openRowAction("OpenShift lift and shift", "Rename");
    const name = within(dialog).getByRole("textbox", { name: /Name/ });
    await userEvent.clear(name);
    await userEvent.type(name, "OpenShift lift and shift 2");

    // Deleted elsewhere; the next poll no longer has it.
    current = { ...archetype, profiles: [archetype.profiles![0]] };
    await act(async () => {
      await queryClient.refetchQueries({
        queryKey: [ARCHETYPE_QUERY_KEY, "1"],
      });
    });
    await waitFor(() =>
      expect(
        screen.queryByRole("cell", { name: "OpenShift lift and shift" })
      ).toBeNull()
    );
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(notifications.pushNotification).toHaveBeenCalledWith({
      title: "Target profile OpenShift lift and shift no longer exists",
      variant: "danger",
    });
    expect(saved).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Create target profile" })
      ).toHaveFocus()
    );
  });
});
