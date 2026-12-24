import userEvent from "@testing-library/user-event";
import { BrowserRouter } from "react-router";

import { MigrationPath } from "@app/agentic";
import { render, screen, within } from "@app/test-config/test-utils";

import { TargetProfilesTable } from "./target-profiles";

// setupTests stubs useLocation; the table's URL state needs the real one.
jest.mock("react-router", () => jest.requireActual("react-router"));
jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);

const path = (archetype: string, id: number, profile: string) =>
  ({
    archetype: { id: archetype.length, name: archetype },
    targetProfile: { id, name: profile },
  }) as MigrationPath;

const paths = [
  path("Java EE", 11, "Quarkus 3.x"),
  path("Spring Boot", 21, "Quarkus 3.x"),
  ...Array.from({ length: 10 }, (_, n) => path("Legacy", 300 + n, `Java ${n}`)),
];

describe("TargetProfilesTable", () => {
  afterEach(() => window.history.replaceState(null, "", "/"));

  const rows = () =>
    screen
      .getAllByRole("row")
      .slice(1)
      .map((row) => row.textContent);

  it("lists the profiles by archetype, ten a page, and filters by either", async () => {
    const user = userEvent.setup();
    render(
      <BrowserRouter>
        <TargetProfilesTable migrationPaths={paths} />
      </BrowserRouter>
    );
    expect(rows()).toHaveLength(10);
    expect(rows().slice(0, 2)).toEqual(["Quarkus 3.xJava EE", "Java 0Legacy"]);

    await user.type(
      screen.getByPlaceholderText("Filter by name"),
      "Quarkus{Enter}"
    );
    expect(rows()).toEqual(["Quarkus 3.xJava EE", "Quarkus 3.xSpring Boot"]);

    await user.click(
      screen.getAllByRole("button", {
        name: "Target profile",
        expanded: false,
      })[0]
    );
    await user.click(screen.getByRole("menuitem", { name: "Archetype" }));
    await user.click(screen.getByRole("combobox", { name: "Type to filter" }));
    await user.click(
      within(screen.getByRole("menuitem", { name: /Spring Boot/ })).getByRole(
        "checkbox"
      )
    );
    expect(rows()).toEqual(["Quarkus 3.xSpring Boot"]);
  });
});
