import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";

import { MigrationPath } from "@app/agentic";
import { withCapabilities } from "@app/test-config/capabilities";
import { render, screen, within } from "@app/test-config/test-utils";

import { TargetProfilesCell, TargetProfilesFact } from "./target-profiles";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);

const javaEe = { id: 1, name: "Java EE Application" };
const springBoot = { id: 2, name: "Spring Boot Application" };

const quarkus: MigrationPath = {
  archetype: javaEe,
  targetProfile: { id: 11, name: "Quarkus 3.x" },
};
const openLiberty: MigrationPath = {
  archetype: javaEe,
  targetProfile: { id: 12, name: "Open Liberty" },
};
const springBoot3: MigrationPath = {
  archetype: springBoot,
  targetProfile: { id: 21, name: "Spring Boot 3" },
};

const renderCell = (migrationPaths: MigrationPath[] | undefined) =>
  render(
    <MemoryRouter>
      <TargetProfilesCell
        planName="Java to Quarkus"
        migrationPaths={migrationPaths}
        linkTo={(pathname) => ({ to: pathname })}
      />
    </MemoryRouter>
  );

describe("TargetProfilesCell", () => {
  it("says Unavailable when the server does not report the target profiles", () => {
    renderCell(undefined);
    expect(screen.getByText("Unavailable")).toBeInTheDocument();
    expect(screen.queryByText("Not assigned")).toBeNull();
  });

  it("says Not assigned without target profiles", () => {
    renderCell([]);
    expect(screen.getByText("Not assigned")).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("shows one target profile with its archetype, linking only the profile", () => {
    const { container } = renderCell([quarkus]);
    expect(container).toHaveTextContent("Quarkus 3.x (Java EE Application)");
    expect(screen.getAllByRole("link")).toHaveLength(1);
    expect(screen.getByRole("link", { name: "Quarkus 3.x" })).toHaveAttribute(
      "href",
      "/archetypes/1/target-profiles#target-profile-11"
    );
  });

  it("counts target profiles of several archetypes and lists them in a popover", async () => {
    const user = userEvent.setup();
    renderCell([openLiberty, quarkus, springBoot3]);
    expect(screen.queryByRole("link")).toBeNull();
    await user.click(screen.getByRole("button", { name: "3 target profiles" }));
    const popover = await screen.findByRole("dialog", {
      name: "Target profiles using Java to Quarkus",
    });
    // In the order given, each written like the single case.
    expect(
      within(popover)
        .getAllByRole("listitem")
        .map((item) => item.textContent)
    ).toEqual([
      "Open Liberty (Java EE Application)",
      "Quarkus 3.x (Java EE Application)",
      "Spring Boot 3 (Spring Boot Application)",
    ]);
    expect(
      within(popover).getByRole("link", { name: "Spring Boot 3" })
    ).toHaveAttribute(
      "href",
      "/archetypes/2/target-profiles#target-profile-21"
    );
    expect(
      within(popover).getByRole("button", { name: "Close" })
    ).toBeInTheDocument();
  });

  it("says Unavailable without target profile plans on the server", () => {
    withCapabilities({ targetProfilePlans: false });
    renderCell([quarkus]);
    expect(screen.getByText("Unavailable")).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();
  });
});

const renderFact = (migrationPaths: MigrationPath[] | undefined) =>
  render(
    <MemoryRouter>
      <TargetProfilesFact migrationPaths={migrationPaths} linkCrumbs={[]} />
    </MemoryRouter>
  );

describe("TargetProfilesFact", () => {
  it("says Unavailable when the server does not report the target profiles", () => {
    renderFact(undefined);
    expect(screen.getByText("Unavailable")).toBeInTheDocument();
    expect(screen.queryByText("Not assigned")).toBeNull();
  });

  it("says Not assigned without target profiles", () => {
    renderFact([]);
    expect(screen.getByText("Not assigned")).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("links each target profile with its archetype as a label", () => {
    renderFact([quarkus, springBoot3]);
    expect(
      screen.getByRole("link", { name: "Quarkus 3.x (Java EE Application)" })
    ).toHaveAttribute(
      "href",
      "/archetypes/1/target-profiles#target-profile-11"
    );
    expect(
      screen.getByRole("link", {
        name: "Spring Boot 3 (Spring Boot Application)",
      })
    ).toHaveAttribute(
      "href",
      "/archetypes/2/target-profiles#target-profile-21"
    );
  });

  it("says Unavailable without target profile plans on the server", () => {
    withCapabilities({ targetProfilePlans: false });
    renderFact([quarkus]);
    expect(screen.getByText("Unavailable")).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();
  });
});
