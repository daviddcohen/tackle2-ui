import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw/http";
import { MemoryRouter } from "react-router";

import { agenticSkillsWriteScopes } from "@app/scopes";
import { stubAgentic } from "@app/test-config/agentic-stubs";
import { render, screen } from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import Archetypes from "../archetypes-page";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);
jest.mock("react-router", () => jest.requireActual("react-router"));
// The overflow menu imports PatternFly's ESM context; Jest resolves the rest
// of PatternFly to the CommonJS build, and both must share one context.
jest.mock(
  "@patternfly/react-core/dist/esm/components/OverflowMenu/OverflowMenuContext",
  () =>
    jest.requireActual(
      "@patternfly/react-core/dist/js/components/OverflowMenu/OverflowMenuContext"
    )
);
jest.mock("@app/Constants", () => ({
  ...jest.requireActual("@app/Constants"),
  isAgenticEnabled: true,
}));

let mockCanManageSkills = true;
jest.mock("@app/auth", () => ({
  ...jest.requireActual("@app/auth"),
  useHasSomeScopes: (scopes: string[]) =>
    scopes === agenticSkillsWriteScopes ? mockCanManageSkills : true,
}));

const openRowActions = async () => {
  stubAgentic(server, { skills: [] });
  server.use(
    http.get("/hub/archetypes", () =>
      HttpResponse.json([{ id: 1, name: "Java EE Application" }])
    )
  );
  render(
    <MemoryRouter>
      <Archetypes />
    </MemoryRouter>
  );
  await userEvent.click(
    await screen.findByRole("button", { name: "Row actions" })
  );
};

describe("Archetypes row actions", () => {
  it("opens Manage skills for the archetype", async () => {
    mockCanManageSkills = true;
    await openRowActions();
    await userEvent.click(
      screen.getByRole("menuitem", { name: "Manage skills" })
    );
    expect(
      await screen.findByRole("dialog", {
        name: "Manage skills for Java EE Application",
      })
    ).toBeInTheDocument();
  });

  it("offers no Manage skills without the skill write scope", async () => {
    mockCanManageSkills = false;
    await openRowActions();
    expect(
      screen.getByRole("menuitem", { name: "Manage target profiles" })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("menuitem", { name: "Manage skills" })
    ).toBeNull();
  });
});
