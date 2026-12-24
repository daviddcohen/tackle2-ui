import * as React from "react";
import userEvent from "@testing-library/user-event";

import { render, screen, waitFor } from "@app/test-config/test-utils";

import {
  MigrationPlanOption,
  MigrationPlanSelect,
} from "./migration-plan-select";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);

const quarkus = { id: "quarkus", name: "Java EE to Quarkus" };
const lift = { id: "lift", name: "Java lift and shift" };
const spring = { id: "spring", name: "Spring Boot 3" };
const cobol: MigrationPlanOption = {
  id: "cobol",
  name: "COBOL to Java",
  description: "The agent Bare has no model.",
  isDisabled: true,
};
const every = [quarkus, lift, spring, cobol];

const renderSelect = (
  props: Partial<React.ComponentProps<typeof MigrationPlanSelect>> = {}
) => {
  const onSelect = jest.fn();
  render(
    <MigrationPlanSelect
      id="plan"
      label="Migration plan"
      placeholder="Assign a plan"
      possible={[quarkus, lift]}
      all={every}
      showAllText="Show all plans"
      onSelect={onSelect}
      {...props}
    />
  );
  return onSelect;
};
const toggle = () => screen.getByRole("button", { name: "Migration plan" });
const names = () =>
  screen
    .getAllByRole("option")
    .map((option) => option.textContent?.replace(cobol.description ?? "", ""));

describe("MigrationPlanSelect", () => {
  it("opens on the possible plans and reaches every other, by keyboard alone", async () => {
    const onSelect = renderSelect();
    toggle().focus();
    await userEvent.keyboard("{Enter}");
    const first = () => screen.getByRole("option", { name: quarkus.name });
    await waitFor(() => expect(first()).toHaveFocus());
    expect(names()).toEqual([quarkus.name, lift.name, "Show all plans"]);
    await userEvent.keyboard("{ArrowDown}{ArrowDown}{Enter}");
    // The option pressed is gone: focus goes to the first plan.
    await waitFor(() => expect(names()).toEqual(every.map(({ name }) => name)));
    await waitFor(() => expect(first()).toHaveFocus());
    await userEvent.keyboard("{ArrowDown}{ArrowDown}{Enter}");
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith(spring.id, true);
    expect(toggle()).toHaveFocus();
  });

  it("takes no plan that cannot run", async () => {
    const onSelect = renderSelect({ possible: [] });
    await userEvent.click(toggle());
    expect(names()).toHaveLength(4);
    const blocked = screen.getByRole("option", { name: /^COBOL to Java/ });
    expect(blocked).toHaveTextContent("The agent Bare has no model.");
    await userEvent.click(blocked);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("says that there are no plans yet", async () => {
    renderSelect({ possible: [], all: [] });
    await userEvent.click(toggle());
    expect(names()).toEqual(["No migration plans yet"]);
  });

  it("finds a plan by what is typed once there are more than ten", async () => {
    const more = Array.from({ length: 7 }, (_value, index) => ({
      id: `more-${index}`,
      name: `Rails upgrade ${index}`,
    }));
    const onSelect = renderSelect({ possible: [], all: [...every, ...more] });
    await userEvent.click(toggle());
    const search = () =>
      screen.getByRole("textbox", { name: "Filter by name" });
    await waitFor(() => expect(search()).toHaveFocus());
    await userEvent.keyboard("zzz");
    expect(names()).toEqual(['No results found for "zzz"']);
    await userEvent.click(screen.getByRole("button", { name: "Reset" }));
    await userEvent.keyboard("lift");
    expect(names()).toEqual([lift.name]);
    await userEvent.keyboard("{ArrowDown}{Enter}");
    expect(onSelect).toHaveBeenCalledWith(lift.id, true);
  });
});
