import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw/http";
import { MemoryRouter, useLocation } from "react-router";

import { Archetype } from "@app/api/models";
import { PageContentWithDrawerProvider } from "@app/components/PageDrawerContext";
import { stubAgentic } from "@app/test-config/agentic-stubs";
import { render, screen } from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import ArchetypeDetailDrawer from "../archetype-detail-drawer";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);
jest.mock("react-router", () => jest.requireActual("react-router"));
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
  profiles: [{ id: 11, name: "Quarkus 3.x", generators: [] }],
};

const SearchProbe = () => {
  const { search } = useLocation();
  return <output aria-label="search">{search}</output>;
};

const tabParam = () =>
  new URLSearchParams(screen.getByLabelText("search").textContent ?? "").get(
    "ar:tab"
  );

const renderDrawer = (entry: string) =>
  render(
    <MemoryRouter initialEntries={[entry]}>
      <PageContentWithDrawerProvider>
        <ArchetypeDetailDrawer
          archetype={archetype}
          onCloseClick={jest.fn()}
          onManageSkills={jest.fn()}
        />
        <SearchProbe />
      </PageContentWithDrawerProvider>
    </MemoryRouter>
  );

const tab = (name: string) => screen.getByRole("tab", { name });

beforeEach(() => {
  stubAgentic(server, { plans: [], skills: [] });
  server.use(
    http.get("/hub/archetypes", () => HttpResponse.json([archetype])),
    http.get("/hub/reviews", () => HttpResponse.json([]))
  );
});

describe("ArchetypeDetailDrawer", () => {
  it("keeps the open tab in the URL", async () => {
    renderDrawer("/archetypes?ar:activeItem=1");
    expect(tab("Details")).toHaveAttribute("aria-selected", "true");
    await userEvent.click(tab("Target profiles"));
    expect(tab("Target profiles")).toHaveAttribute("aria-selected", "true");
    expect(tabParam()).toBe("1");
  });

  it("opens on the tab its URL names", async () => {
    renderDrawer("/archetypes?ar:activeItem=1&ar:tab=1");
    expect(tab("Target profiles")).toHaveAttribute("aria-selected", "true");
    expect(await screen.findByText("Not assigned")).toBeInTheDocument();
  });
});
