import userEvent from "@testing-library/user-event";

import { ApplicationMigrationPath } from "@app/agentic";
import { render, screen } from "@app/test-config/test-utils";

import { RunRow } from "./run-rows";
import { RunTargetProfileField } from "./run-target-profile-field";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);

const path = (id: number, name: string): ApplicationMigrationPath => ({
  archetype: { id: 1, name: "Java EE" },
  targetProfile: { id, name },
  plan: { id: "lift", name: "Java lift and shift" },
});
const openJdk = path(12, "OpenJDK 21");
const quarkus = path(11, "Quarkus 3.x");
const java8 = path(32, "Java 8");

const row = (
  id: number,
  candidates: ApplicationMigrationPath[],
  chosen?: ApplicationMigrationPath
): RunRow => ({
  id,
  name: `App ${id}`,
  archetypes: [],
  status: "ready",
  sharesRepository: false,
  branch: "konveyor/x",
  targetProfile: { candidates, path: chosen },
});
const renderField = (rows: RunRow[]) => {
  const onSelect = jest.fn();
  render(
    <RunTargetProfileField
      id="field"
      rows={rows}
      isFixed={false}
      onSelect={onSelect}
    />
  );
  return onSelect;
};
const field = () => screen.getByRole("button", { name: /^Target profile/ });

describe("RunTargetProfileField", () => {
  it("shows only where an application has several to choose from", () => {
    renderField([row(1, [openJdk], openJdk), row(2, [])]);
    expect(screen.queryByText("Target profile")).toBeNull();
  });

  it("names those in use and says what None leaves out", async () => {
    const onSelect = renderField([
      row(1, [openJdk, java8], java8),
      row(2, [openJdk, quarkus]),
      row(3, [openJdk], openJdk),
    ]);
    expect(field()).toHaveTextContent("Java 8, None");
    expect(field()).toHaveAccessibleDescription(
      "1 application has several target profiles and uses None, which leaves out those profiles' skills."
    );
    await userEvent.click(field());
    await userEvent.click(
      screen.getByRole("option", {
        name: /^Quarkus 3\.x.*Applies to 1 of 2 applications/,
      })
    );
    expect(onSelect).toHaveBeenLastCalledWith(11);
  });
});
