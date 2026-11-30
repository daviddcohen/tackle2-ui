import { MemoryRouter } from "react-router-dom";

import { MigrationPlan } from "@app/agentic";
import { Archetype } from "@app/api/models";
import { agenticWorkflowsReadScopes, archetypesWriteScopes } from "@app/scopes";
import {
  type AgenticFixtures,
  agenticError,
  stubAgentic,
  stubAgenticPending,
} from "@app/test-config/agentic-stubs";
import { withCapabilities } from "@app/test-config/capabilities";
import { render, screen, within } from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import { TabTargetProfiles } from "../tab-target-profiles";

const linkTo = (pathname: string) => ({ to: pathname });

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);
jest.mock("react-router-dom", () => jest.requireActual("react-router-dom"));
const mockAgentic = { enabled: true };
jest.mock("@app/Constants", () => ({
  ...jest.requireActual("@app/Constants"),
  get isAgenticEnabled() {
    return mockAgentic.enabled;
  },
}));

// `denied` holds scope lists (compared by identity) refused on their own.
const mockGrantedScopes = { all: true, denied: [] as string[][] };
jest.mock("@app/auth", () => ({
  ...jest.requireActual("@app/auth"),
  useHasSomeScopes: (scopes: string[]) =>
    mockGrantedScopes.all && !mockGrantedScopes.denied.includes(scopes),
}));

const archetype: Archetype = {
  id: 1,
  name: "Java EE Application",
  description: "",
  comments: "",
  tags: [],
  criteria: [],
  profiles: [
    { id: 11, name: "Quarkus 3.x", generators: [] },
    { id: 12, name: "OpenShift lift and shift", generators: [] },
  ],
};

const plan = (
  id: string,
  name: string,
  paths: { archetypeId: number; profileId: number }[]
): MigrationPlan => ({
  id,
  name,
  description: "",
  stages: [],
  migrationPaths: paths.map(({ archetypeId, profileId }) => ({
    archetype: { id: archetypeId, name: String(archetypeId) },
    targetProfile: { id: profileId, name: String(profileId) },
  })),
});

const servePlans = (plans: AgenticFixtures["plans"]) =>
  stubAgentic(server, { plans });

const renderTab = (value: Archetype = archetype) =>
  render(
    <MemoryRouter>
      <TabTargetProfiles archetype={value} linkTo={linkTo} />
    </MemoryRouter>
  );

beforeEach(() => {
  mockGrantedScopes.all = true;
  mockGrantedScopes.denied = [];
  mockAgentic.enabled = true;
});

describe("TabTargetProfiles", () => {
  it("lists each profile with the plan it uses", async () => {
    servePlans([
      plan("1", "Java EE to Quarkus", [{ archetypeId: 1, profileId: 11 }]),
      // Another archetype's profile uses it, not this archetype's.
      plan("2", "Java lift and shift", [{ archetypeId: 3, profileId: 32 }]),
    ]);
    renderTab();

    expect(
      screen.getByText(
        "Each target profile is a migration path for applications in this archetype, and can use one migration plan. A migration plan run picks one target profile for each application."
      )
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Manage target profiles" })
    ).toHaveAttribute("href", "/archetypes/1/target-profiles");
    const table = screen.getByRole("grid", { name: "Target profiles" });
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((header) => header.textContent)
    ).toEqual(["Target profile", "Migration plan"]);

    expect(
      await within(table).findByRole("link", { name: "Java EE to Quarkus" })
    ).toHaveAttribute("href", "/migration-plans/1");
    expect(
      within(table).getByRole("link", { name: "Quarkus 3.x" })
    ).toHaveAttribute(
      "href",
      "/archetypes/1/target-profiles#target-profile-11"
    );
    expect(within(table).getByText("Not assigned")).toBeInTheDocument();
    expect(within(table).queryByText("Java lift and shift")).toBeNull();
  });

  it("names a plan shared with another archetype's profile", async () => {
    servePlans([
      plan("3", "Java lift and shift", [
        { archetypeId: 1, profileId: 12 },
        { archetypeId: 3, profileId: 32 },
      ]),
    ]);
    renderTab();

    const table = screen.getByRole("grid", { name: "Target profiles" });
    expect(
      await within(table).findByRole("link", { name: "Java lift and shift" })
    ).toHaveAttribute("href", "/migration-plans/3");
    expect(
      within(table).getByRole("row", { name: /OpenShift lift and shift/ })
    ).toHaveTextContent("Java lift and shift");
  });

  it("never reads a failed plans query as not assigned", async () => {
    servePlans(agenticError(403));
    renderTab();

    expect(await screen.findAllByText("Unavailable")).toHaveLength(2);
    expect(screen.queryByText("Not assigned")).toBeNull();
  });

  it("keeps upstream's table and asks for no plans where plans do not record their target profiles", () => {
    withCapabilities({ targetProfilePlans: false });
    const requests: string[] = [];
    servePlans(() => {
      requests.push("plans");
      return [plan("1", "Java EE to Quarkus", [])];
    });
    renderTab({
      ...archetype,
      profiles: [
        {
          id: 11,
          name: "Quarkus 3.x",
          generators: [{ id: 2, name: "OpenShift manifests" }],
          analysisProfile: { id: 1, name: "Java EE to Quarkus" },
        },
        { id: 12, name: "OpenShift lift and shift", generators: [] },
      ],
    });

    const table = screen.getByRole("grid", { name: "Target profiles" });
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((header) => header.textContent)
    ).toEqual(["Name", "Generators", "Analysis profile"]);
    const quarkus = within(table).getByRole("row", { name: /Quarkus 3.x/ });
    expect(quarkus).toHaveTextContent("OpenShift manifests");
    expect(quarkus).toHaveTextContent("Java EE to Quarkus");
    expect(
      within(table).getByRole("row", { name: /OpenShift lift and shift/ })
    ).toHaveTextContent("Not assigned");
    expect(screen.queryByText("Unavailable")).toBeNull();
    expect(screen.queryByText(/can use one migration plan/)).toBeNull();
    expect(
      screen.getByRole("link", { name: "Manage target profiles" })
    ).toHaveAttribute("href", "/archetypes/1/target-profiles");
    expect(requests).toEqual([]);
  });

  it("explains where profiles come from without the plan step where plans do not record their target profiles", () => {
    withCapabilities({ targetProfilePlans: false });
    renderTab({ ...archetype, profiles: [] });

    expect(
      screen.getByRole("heading", { name: "No target profiles yet", level: 3 })
    ).toBeInTheDocument();
    expect(screen.queryByText(/assign a migration plan/)).toBeNull();
  });

  it("keeps upstream's table and requests no plans for a user who may not read them", () => {
    mockGrantedScopes.denied = [agenticWorkflowsReadScopes];
    const requests: string[] = [];
    servePlans(() => {
      requests.push("plans");
      return agenticError(403);
    });
    renderTab();

    // A column the user cannot read in any row is left out.
    const table = screen.getByRole("grid", { name: "Target profiles" });
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((header) => header.textContent)
    ).toEqual(["Name", "Generators", "Analysis profile"]);
    expect(screen.queryByText("Unavailable")).toBeNull();
    expect(screen.queryByText(/can use one migration plan/)).toBeNull();
    expect(screen.queryAllByText("Loading")).toHaveLength(0);
    expect(requests).toEqual([]);
  });

  it("leaves the plan step out of the empty state for a user who may not read plans", () => {
    mockGrantedScopes.denied = [agenticWorkflowsReadScopes];
    renderTab({ ...archetype, profiles: [] });

    expect(
      screen.getByRole("heading", { name: "No target profiles yet", level: 3 })
    ).toBeInTheDocument();
    expect(screen.queryByText(/assign a migration plan/)).toBeNull();
  });

  it("shows a skeleton, not 'Not assigned', while plans load", () => {
    stubAgenticPending(server, "plans");
    renderTab();

    expect(screen.getAllByText("Loading")).toHaveLength(2);
    expect(screen.queryByText("Not assigned")).toBeNull();
  });

  it("has no manage link without the archetype write scope", async () => {
    mockGrantedScopes.denied = [archetypesWriteScopes];
    servePlans([]);
    renderTab();

    expect(await screen.findAllByText("Not assigned")).toHaveLength(2);
    expect(
      screen.queryByRole("link", { name: "Manage target profiles" })
    ).toBeNull();
  });

  it("explains where profiles come from when there are none", () => {
    servePlans([]);
    renderTab({ ...archetype, profiles: [] });

    expect(
      screen.getByRole("heading", { name: "No target profiles yet", level: 3 })
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Create a target profile for where applications in this archetype are going, then assign a migration plan to it."
      )
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Manage target profiles" })
    ).toBeInTheDocument();
  });

  it("says profiles appear once created, with no link, for read-only users", () => {
    mockGrantedScopes.all = false;
    renderTab({ ...archetype, profiles: [] });

    expect(
      screen.getByRole("heading", { name: "No target profiles yet" })
    ).toBeInTheDocument();
    expect(
      screen.getByText("Target profiles appear here once they are created.")
    ).toBeInTheDocument();
    expect(screen.queryByText(/^Create a target profile/)).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("says Not assigned for an analysis profile it lacks, without the agentic API", () => {
    mockAgentic.enabled = false;
    renderTab({
      ...archetype,
      profiles: [
        {
          id: 11,
          name: "Quarkus 3.x",
          generators: [],
          analysisProfile: { id: 1, name: "Java EE to Quarkus" },
        },
        { id: 12, name: "OpenShift lift and shift", generators: [] },
      ],
    });

    const table = screen.getByRole("grid", { name: "Target profiles" });
    expect(
      within(table).getByRole("row", { name: /Quarkus 3.x/ })
    ).toHaveTextContent("Java EE to Quarkus");
    expect(
      within(table).getByRole("row", { name: /OpenShift lift and shift/ })
    ).toHaveTextContent("Not assigned");
  });
});
