import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";

import { Skill } from "@app/agentic";
import { Archetype } from "@app/api/models";
import { agenticError, stubAgentic } from "@app/test-config/agentic-stubs";
import { withCapabilities } from "@app/test-config/capabilities";
import { render, screen } from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import { TabDetailsContent } from "../tab-details-content";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);
jest.mock("react-router", () => jest.requireActual("react-router"));
jest.mock("@app/Constants", () => ({
  ...jest.requireActual("@app/Constants"),
  isAgenticEnabled: true,
}));

let mockCanWrite = true;
jest.mock("@app/auth", () => ({
  ...jest.requireActual("@app/auth"),
  useHasSomeScopes: () => mockCanWrite,
}));

const archetype: Archetype = {
  id: 1,
  name: "Java EE Application",
  description: "",
  comments: "",
  tags: [],
  criteria: [],
  profiles: [{ id: 11, name: "Quarkus 3.x", generators: [] }],
};

const skill = (
  name: string,
  scope: "archetype" | "targetProfile",
  id: number,
  loadPolicy?: Skill["loadPolicy"]
): Skill => ({
  id: name,
  name,
  description: "",
  sourceType: "inline",
  loadPolicy,
  associations: [{ scope, resource: { id, name: "" } }],
});

const renderDetails = () => {
  const onManageSkills = jest.fn();
  render(
    <MemoryRouter>
      <TabDetailsContent
        archetype={archetype}
        onManageSkills={onManageSkills}
      />
    </MemoryRouter>
  );
  return onManageSkills;
};

const manageSkills = () =>
  screen.queryByRole("button", {
    name: "Manage skills for Java EE Application",
  });

beforeEach(() => {
  mockCanWrite = true;
});

describe("The skills of an archetype", () => {
  it("lists its own, not those of its target profiles", async () => {
    stubAgentic(server, {
      skills: [
        skill("Builds", "archetype", 1, "rule"),
        skill("Namespaces", "archetype", 1),
        skill("Other archetype", "archetype", 2),
        skill("Quarkus", "targetProfile", 11),
      ],
    });
    const onManageSkills = renderDetails();
    expect(
      await screen.findByRole("link", { name: "Builds (Always followed)" })
    ).toHaveAttribute("href", "/skills/Builds");
    expect(screen.getAllByRole("link").map((link) => link.textContent)).toEqual(
      ["Builds (Always followed)", "Namespaces"]
    );

    await userEvent.click(manageSkills()!);
    expect(onManageSkills).toHaveBeenCalledWith({
      scope: "archetype",
      id: 1,
      name: "Java EE Application",
    });
  });

  it("says when they cannot be loaded, and offers a reader no change", async () => {
    mockCanWrite = false;
    stubAgentic(server, { skills: agenticError(403) });
    renderDetails();
    expect(await screen.findByText("Unavailable")).toBeInTheDocument();
    expect(manageSkills()).toBeNull();
  });

  it("are left out on a Hub that keeps none", () => {
    withCapabilities({ hubScopeSkills: false });
    renderDetails();
    expect(screen.getByText("Description")).toBeInTheDocument();
    expect(screen.queryByText("Skills")).toBeNull();
    expect(manageSkills()).toBeNull();
  });
});
