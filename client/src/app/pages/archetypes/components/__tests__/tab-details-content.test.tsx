import { MemoryRouter } from "react-router-dom";

import { Archetype } from "@app/api/models";
import { stubAgentic } from "@app/test-config/agentic-stubs";
import { withCapabilities } from "@app/test-config/capabilities";
import { render, screen } from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import { TabDetailsContent } from "../tab-details-content";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);
jest.mock("react-router-dom", () => jest.requireActual("react-router-dom"));
jest.mock("@app/Constants", () => ({
  ...jest.requireActual("@app/Constants"),
  isAgenticEnabled: true,
}));

const archetype: Archetype = {
  id: 1,
  name: "Java EE Application",
  description: "",
  comments: "",
  tags: [],
  criteria: [],
  profiles: [],
};

const renderTab = () =>
  render(
    <MemoryRouter>
      <TabDetailsContent
        archetype={archetype}
        linkTo={(pathname) => ({ to: pathname })}
        onManageSkills={jest.fn()}
      />
    </MemoryRouter>
  );

describe("TabDetailsContent", () => {
  it("shows the archetype's Skills where the server keeps attached skills", async () => {
    stubAgentic(server, { skills: [] });
    renderTab();
    expect(await screen.findByText("Skills")).toBeInTheDocument();
  });

  it("leaves Skills out on a server that keeps no attached skills", () => {
    withCapabilities({ hubScopeSkills: false });
    renderTab();
    expect(screen.getByText("Description")).toBeInTheDocument();
    expect(screen.queryByText("Skills")).toBeNull();
    expect(screen.queryByText("Unavailable")).toBeNull();
  });
});
