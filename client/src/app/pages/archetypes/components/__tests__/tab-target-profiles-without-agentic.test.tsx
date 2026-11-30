import { MemoryRouter } from "react-router-dom";

import { Archetype } from "@app/api/models";
import { stubAgentic } from "@app/test-config/agentic-stubs";
import { render, screen, within } from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import { TabTargetProfiles } from "../tab-target-profiles";

const linkTo = (pathname: string) => ({ to: pathname });

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);
jest.mock("react-router-dom", () => jest.requireActual("react-router-dom"));
jest.mock("@app/Constants", () => ({
  ...jest.requireActual("@app/Constants"),
  isAgenticEnabled: false,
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
      analysisProfile: { id: 1, name: "Java EE to Quarkus" },
    },
  ],
};

describe("TabTargetProfiles without the agentic API", () => {
  it("keeps the upstream columns and asks for no plans", () => {
    const plansRequested = jest.fn();
    stubAgentic(server, {
      plans: () => {
        plansRequested();
        return [];
      },
    });
    render(
      <MemoryRouter>
        <TabTargetProfiles archetype={archetype} linkTo={linkTo} />
      </MemoryRouter>
    );

    const table = screen.getByRole("grid", { name: "Target profiles" });
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((header) => header.textContent)
    ).toEqual(["Name", "Generators", "Analysis profile"]);
    expect(within(table).getByText("Java EE to Quarkus")).toBeInTheDocument();
    expect(
      screen.queryByText(
        "Each target profile is a migration path for applications in this archetype, and can use one migration plan. A migration plan run picks one target profile for each application."
      )
    ).toBeNull();
    expect(plansRequested).not.toHaveBeenCalled();
  });
});
