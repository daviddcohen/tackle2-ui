import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw/http";
import { MemoryRouter } from "react-router";

import { Archetype } from "@app/api/models";
import { NotificationsContext } from "@app/components/NotificationsContext";
import {
  createMockNotifications,
  render,
  screen,
  waitFor,
  within,
} from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import { AssignAnalysisProfileModal } from "../assign-analysis-profile-modal";
import { ManageGeneratorsModal } from "../manage-generators-modal";
import {
  CreateTargetProfileModal,
  RenameTargetProfileModal,
} from "../target-profile-form";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);
jest.mock("react-router", () => jest.requireActual("react-router"));

let mockIsAdmin = true;
jest.mock("@app/auth", () => ({
  ...jest.requireActual("@app/auth"),
  useHasSomeScopes: () => mockIsAdmin,
}));

const buildAssets = { id: 1, name: "Container build assets" };
const manifests = { id: 2, name: "OpenShift manifests" };
// Deleted since: the Hub's lists no longer have them.
const oldGenerator = { id: 9, name: "Legacy descriptors" };
const oldRules = { id: 9, name: "Legacy rules" };
const quarkusRules = { id: 3, name: "Quarkus rules" };
const eapRules = { id: 4, name: "EAP rules" };

const quarkus = {
  id: 11,
  name: "Quarkus 3.x",
  generators: [manifests, oldGenerator],
  analysisProfile: oldRules,
};
const liftAndShift = { id: 12, name: "Lift and shift", generators: [] };
const archetype: Archetype = {
  id: 1,
  name: "Java EE Application",
  description: "",
  comments: "",
  tags: [],
  criteria: [],
  profiles: [quarkus, liftAndShift],
};

/** The archetype as the Hub has it when a dialog saves. */
let inHub: Archetype;
/** Somebody else changes the Quarkus profile while its dialog is open. */
const changeInHub = (change: Partial<typeof quarkus>) => {
  const changed = { ...quarkus, ...change };
  inHub = { ...archetype, profiles: [changed, liftAndShift] };
  return changed;
};

const saved = jest.fn();
let notifications: ReturnType<typeof createMockNotifications>;
let onClose: jest.Mock;

beforeEach(() => {
  mockIsAdmin = true;
  inHub = archetype;
  saved.mockClear();
  notifications = createMockNotifications();
  onClose = jest.fn();
  server.use(
    http.get("/hub/generators", () =>
      HttpResponse.json([buildAssets, manifests])
    ),
    http.get("/hub/analysis/profiles", () =>
      HttpResponse.json([quarkusRules, eapRules])
    ),
    http.get("/hub/archetypes/1", () => HttpResponse.json(inHub)),
    http.put("/hub/archetypes/1", async ({ request }) => {
      saved(((await request.json()) as Archetype).profiles);
      return new HttpResponse(null, { status: 204 });
    })
  );
});

const refuseNextSave = () =>
  server.use(
    http.put(
      "/hub/archetypes/1",
      () => HttpResponse.json({ error: "Refused" }, { status: 409 }),
      { once: true }
    )
  );

/** Holds the next save until the function it returns is called. */
const holdNextSave = () => {
  let answer = () => {};
  const isAnswered = new Promise<void>((resolve) => (answer = resolve));
  server.use(
    http.put(
      "/hub/archetypes/1",
      async ({ request }) => {
        saved(((await request.json()) as Archetype).profiles);
        await isAnswered;
        return new HttpResponse(null, { status: 204 });
      },
      { once: true }
    )
  );
  return () => answer();
};

const open = (dialog: React.ReactElement) =>
  render(
    <NotificationsContext.Provider value={notifications}>
      <MemoryRouter>{dialog}</MemoryRouter>
    </NotificationsContext.Provider>
  );

const click = async (name: string) =>
  userEvent.click(await screen.findByRole("button", { name }));

const expectToast = (title: string, variant = "success") =>
  waitFor(() =>
    expect(notifications.pushNotification).toHaveBeenLastCalledWith({
      title,
      variant,
    })
  );

/** Nothing can be saved: only Close, in the footer and in the corner. */
const expectOnlyClose = () =>
  expect(
    within(screen.getByRole("dialog"))
      .getAllByRole("button")
      .map((button) => button.textContent)
  ).toEqual(["", "Close"]);

describe("CreateTargetProfileModal", () => {
  const openCreate = async () => {
    open(<CreateTargetProfileModal archetype={archetype} onClose={onClose} />);
    return screen.findByRole("textbox", { name: /Name/ });
  };

  it("adds a profile, once, and stays open until it is saved", async () => {
    const answer = holdNextSave();
    const name = await openCreate();
    await waitFor(() => expect(name).toHaveFocus());
    await userEvent.type(name, "Payara 6");
    await userEvent.click(screen.getByText("Container build assets"));
    await click("Add selected");
    const create = screen.getByRole("button", { name: "Create" });
    await userEvent.click(create);
    await waitFor(() => expect(saved).toHaveBeenCalled());
    await userEvent.click(create);
    await userEvent.keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();

    answer();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    await expectToast("Target profile Payara 6 created");
    expect(saved.mock.calls).toEqual([
      [
        [
          quarkus,
          liftAndShift,
          { id: 0, name: "Payara 6", generators: [buildAssets] },
        ],
      ],
    ]);
  });

  it("refuses a name that is too short, or that the archetype already has", async () => {
    const name = await openCreate();
    await userEvent.type(name, "Qu");
    expect(
      await screen.findByText("This field must contain at least 3 characters.")
    ).toBeInTheDocument();
    await userEvent.type(name, "arkus 3.x");
    expect(
      await screen.findByText("A target profile with this name already exists.")
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create" })).toBeDisabled();
  });

  it("keeps what was typed when the save fails", async () => {
    refuseNextSave();
    const name = await openCreate();
    await userEvent.type(name, "Payara 6");
    await click("Create");
    await expectToast("Refused", "danger");
    expect(onClose).not.toHaveBeenCalled();
    expect(name).toHaveValue("Payara 6");
  });

  it("closes an open help on Escape, and not the dialog", async () => {
    await openCreate();
    await click("More information about generators");
    const help = await screen.findByText(/^Assets generated for/);
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(help).not.toBeInTheDocument());
    expect(onClose).not.toHaveBeenCalled();
    await userEvent.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalled();
  });

  it("still creates when the generators cannot be loaded", async () => {
    server.use(
      http.get("/hub/generators", () => new HttpResponse(null, { status: 500 }))
    );
    const name = await openCreate();
    expect(
      screen.getByText("Generators could not be loaded")
    ).toBeInTheDocument();
    await userEvent.type(name, "Payara 6");
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Create" })).toBeEnabled()
    );
  });
});

describe("RenameTargetProfileModal", () => {
  it("renames the profile and keeps what else the Hub has for it", async () => {
    const changed = changeInHub({ generators: [buildAssets] });
    open(
      <RenameTargetProfileModal
        archetype={archetype}
        profile={quarkus}
        onClose={onClose}
      />
    );
    const name = screen.getByRole("textbox", { name: /Name/ });
    expect(name).toHaveValue("Quarkus 3.x");
    await userEvent.clear(name);
    await userEvent.type(name, "Lift and shift");
    expect(
      await screen.findByText("A target profile with this name already exists.")
    ).toBeInTheDocument();
    await userEvent.clear(name);
    await userEvent.type(name, "Quarkus 3.15");
    const answer = holdNextSave();
    await click("Save");
    await waitFor(() => expect(saved).toHaveBeenCalled());
    await userEvent.keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();
    answer();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    await expectToast("Target profile renamed to Quarkus 3.15");
    expect(saved).toHaveBeenCalledWith([
      { ...changed, name: "Quarkus 3.15" },
      liftAndShift,
    ]);
  });
});

describe("ManageGeneratorsModal", () => {
  const openGenerators = (profile = quarkus) =>
    open(
      <ManageGeneratorsModal
        archetype={archetype}
        profile={profile}
        onClose={onClose}
      />
    );

  it("adds and removes generators, and keeps the choice when a save fails", async () => {
    const renamed = changeInHub({ name: "Quarkus 3.15" });
    refuseNextSave();
    openGenerators();
    await userEvent.click(await screen.findByText("Container build assets"));
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    await click("Add selected");
    await userEvent.click(screen.getByText("Legacy descriptors"));
    await click("Remove selected");
    await click("Save");
    await expectToast("Refused", "danger");
    expect(onClose).not.toHaveBeenCalled();

    const answer = holdNextSave();
    await click("Save");
    await waitFor(() => expect(saved).toHaveBeenCalled());
    await userEvent.keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();
    answer();
    await expectToast("Generators for Quarkus 3.x updated");
    expect(onClose).toHaveBeenCalled();
    expect(saved).toHaveBeenCalledWith([
      { ...renamed, generators: [buildAssets, manifests] },
      liftAndShift,
    ]);
  });

  it("closes an open help on Escape, and not the dialog", async () => {
    openGenerators();
    await click("More information about generators");
    const help = await screen.findByText(/^Assets generated for/);
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(help).not.toBeInTheDocument());
    expect(onClose).not.toHaveBeenCalled();
  });

  it("says when the generators cannot be loaded", async () => {
    server.use(
      http.get("/hub/generators", () => new HttpResponse(null, { status: 500 }))
    );
    openGenerators();
    expect(
      await screen.findByText("Generators could not be loaded")
    ).toBeInTheDocument();
    expectOnlyClose();
  });

  it.each([true, false])(
    "links to the generators page when there are none (admin: %s)",
    async (isAdmin) => {
      mockIsAdmin = isAdmin;
      server.use(http.get("/hub/generators", () => HttpResponse.json([])));
      openGenerators({ ...quarkus, generators: [] });
      expect(await screen.findByText("No generators yet")).toBeInTheDocument();
      expectOnlyClose();
      expect(
        screen.queryAllByRole("link", { name: "Go to generators" })
      ).toHaveLength(isAdmin ? 1 : 0);
    }
  );
});

describe("AssignAnalysisProfileModal", () => {
  const openAnalysisProfile = async (profile = quarkus) => {
    open(
      <AssignAnalysisProfileModal
        archetype={archetype}
        profile={profile}
        onClose={onClose}
      />
    );
    return screen.findByRole("combobox", { name: "Analysis profile" });
  };

  it("assigns another profile, and keeps the choice when a save fails", async () => {
    const renamed = changeInHub({ name: "Quarkus 3.15" });
    refuseNextSave();
    const input = await openAnalysisProfile();
    // Shown although the list no longer has it.
    expect(input).toHaveValue("Legacy rules");
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    await userEvent.click(input);
    await userEvent.click(
      await screen.findByRole("option", { name: "EAP rules" })
    );
    await click("Save");
    await expectToast("Refused", "danger");
    expect(onClose).not.toHaveBeenCalled();
    expect(input).toHaveValue("EAP rules");

    await click("Save");
    await expectToast("Analysis profile for Quarkus 3.x updated");
    expect(onClose).toHaveBeenCalled();
    expect(saved).toHaveBeenCalledWith([
      { ...renamed, analysisProfile: eapRules },
      liftAndShift,
    ]);
  });

  it("removes the analysis profile, and stays open until that is saved", async () => {
    const answer = holdNextSave();
    await openAnalysisProfile();
    await click("Clear input value");
    await click("Save");
    await waitFor(() => expect(saved).toHaveBeenCalled());
    await userEvent.keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();
    answer();
    await expectToast("Analysis profile for Quarkus 3.x removed");
    const { analysisProfile: _removed, ...rest } = quarkus;
    expect(saved).toHaveBeenCalledWith([rest, liftAndShift]);
  });

  it("says when the analysis profiles cannot be loaded", async () => {
    server.use(
      http.get(
        "/hub/analysis/profiles",
        () => new HttpResponse(null, { status: 500 })
      )
    );
    open(
      <AssignAnalysisProfileModal
        archetype={archetype}
        profile={liftAndShift}
        onClose={onClose}
      />
    );
    expect(
      await screen.findByText("Analysis profiles could not be loaded")
    ).toBeInTheDocument();
    expectOnlyClose();
  });

  it("links to the analysis profiles page when there are none", async () => {
    server.use(http.get("/hub/analysis/profiles", () => HttpResponse.json([])));
    open(
      <AssignAnalysisProfileModal
        archetype={archetype}
        profile={liftAndShift}
        onClose={onClose}
      />
    );
    expect(
      await screen.findByRole("link", { name: "Go to analysis profiles" })
    ).toHaveAttribute("href", "/analysis-profiles");
    expectOnlyClose();
  });
});
