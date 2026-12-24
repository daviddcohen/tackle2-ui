import { MemoryRouter } from "react-router";

import { MigrationPlan } from "@app/agentic";
import { Archetype } from "@app/api/models";
import { archetypesWriteScopes } from "@app/scopes";
import { agenticError, stubAgentic } from "@app/test-config/agentic-stubs";
import { render, screen, within } from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import { TabTargetProfiles } from "../tab-target-profiles";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);
jest.mock("react-router", () => jest.requireActual("react-router"));

let mockIsAgenticEnabled = true;
jest.mock("@app/Constants", () => ({
  ...jest.requireActual("@app/Constants"),
  get isAgenticEnabled() {
    return mockIsAgenticEnabled;
  },
}));

let mockIsReader = false;
jest.mock("@app/auth", () => ({
  ...jest.requireActual("@app/auth"),
  useHasSomeScopes: (scopes: string[]) =>
    !(mockIsReader && scopes === archetypesWriteScopes),
}));

const archetype: Archetype = {
  id: 1,
  name: "Java EE Application",
  description: "",
  comments: "",
  tags: [],
  criteria: [],
  profiles: [
    {
      id: 11,
      name: "Quarkus 3.x",
      generators: [{ id: 2, name: "OpenShift manifests" }],
      analysisProfile: { id: 1, name: "Java EE rules" },
    },
    { id: 12, name: "Lift and shift", generators: [] },
  ],
};
const plan: MigrationPlan = {
  id: "1",
  name: "Quarkus migration",
  description: "",
  stages: [],
  migrationPaths: [
    {
      archetype: { id: 1, name: "Java EE Application" },
      targetProfile: { id: 11, name: "Quarkus 3.x" },
    },
  ],
};

const renderTab = (value = archetype) =>
  render(
    <MemoryRouter>
      <TabTargetProfiles archetype={value} />
    </MemoryRouter>
  );
const columns = () =>
  screen.getAllByRole("columnheader").map((header) => header.textContent);
const row = (name: RegExp) => within(screen.getByRole("row", { name }));

beforeEach(() => {
  mockIsAgenticEnabled = true;
  mockIsReader = false;
});

describe("TabTargetProfiles", () => {
  it("links each profile to its row on the page, with its plan", async () => {
    stubAgentic(server, { plans: [plan] });
    renderTab();
    expect(columns()).toEqual(["Name", "Migration plan"]);
    // The plans are not read yet.
    expect(screen.queryByText("Not assigned")).toBeNull();
    expect(screen.getByRole("link", { name: "Quarkus 3.x" })).toHaveAttribute(
      "href",
      "/archetypes/1/target-profiles#target-profile-11"
    );
    expect(
      await row(/Quarkus 3.x/).findByRole("link", { name: "Quarkus migration" })
    ).toHaveAttribute("href", "/migration-plans/1");
    expect(row(/Lift and shift/).getByText("Not assigned")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Manage target profiles" })
    ).toHaveAttribute("href", "/archetypes/1/target-profiles");
  });

  it("does not call a plan it cannot read not assigned", async () => {
    stubAgentic(server, { plans: agenticError(403) });
    renderTab();
    expect(await screen.findAllByText("Unavailable")).toHaveLength(2);
    expect(screen.queryByText("Not assigned")).toBeNull();
  });

  it("offers a reader View target profiles", () => {
    mockIsReader = true;
    stubAgentic(server, { plans: [] });
    renderTab({ ...archetype, profiles: [] });
    expect(
      screen.getByText("No target profiles have been created")
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "View target profiles" })
    ).toHaveAttribute("href", "/archetypes/1/target-profiles");
  });

  it("shows generators and analysis profile without the agentic UI", () => {
    mockIsAgenticEnabled = false;
    renderTab();
    expect(columns()).toEqual(["Name", "Generators", "Analysis profile"]);
    expect(row(/Quarkus 3.x/).getByText("Java EE rules")).toBeInTheDocument();
  });
});
