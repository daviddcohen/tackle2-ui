import { useState } from "react";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { MultiSelect, MultiSelectProps } from "../MultiSelect";

const options = Array.from({ length: 40 }, (_, i) => ({
  value: `v${i + 1}`,
  label: `Option ${i + 1}`,
}));
const firstValues = (count: number) =>
  options.slice(0, count).map(({ value }) => value);

const renderSelect = (
  initialValues: string[],
  props: Partial<MultiSelectProps> = {}
) => {
  const { lockedValues = [] } = props;
  const ControlledMultiSelect = () => {
    const [values, setValues] = useState(initialValues);
    return (
      <MultiSelect
        toggleId="multi"
        options={options}
        values={values}
        hasCheckbox
        hasChips
        onSelect={(value) =>
          value != null &&
          setValues((current) =>
            current.includes(value)
              ? current.filter((v) => v !== value)
              : [...current, value]
          )
        }
        onClear={() => setValues(lockedValues)}
        {...props}
      />
    );
  };
  render(<ControlledMultiSelect />);
};

const chips = () =>
  within(screen.getByRole("list", { name: "Current selections" }));
const chipNames = () =>
  chips()
    .getAllByText(/^Option/)
    .map((chip) => chip.textContent);
const removeButtons = () =>
  chips().queryAllByRole("button", { name: "terms.removeSelection" });
const clearButton = () =>
  screen.queryByRole("button", { name: "actions.clearInputValue" });
const isMenuOpen = () =>
  screen.getByRole("combobox").getAttribute("aria-expanded") === "true";

describe("MultiSelect", () => {
  it("names, describes and requires its input as the form asks", () => {
    render(<div id="helper">Pick one or more.</div>);
    renderSelect([], {
      inputAriaLabel: "Skills",
      inputAriaDescribedBy: "helper",
      isRequired: true,
    });
    const input = screen.getByRole("combobox", { name: "Skills" });
    expect(input).toHaveAccessibleDescription("Pick one or more.");
    expect(input).toBeRequired();
  });

  it.each([
    ["menu", true],
    ["listbox", false],
  ])("names its %s of options", async (role, hasCheckbox) => {
    renderSelect([], { ariaLabel: "Skills", hasCheckbox });
    await userEvent.click(screen.getByRole("combobox"));
    expect(await screen.findByRole(role, { name: "Skills" })).toBeVisible();
  });

  it("finds options by their matchText too", async () => {
    renderSelect([], {
      options: [
        { value: "1", label: "Billing API", matchText: "Struts Application" },
        { value: "2", label: "Orders" },
      ],
    });
    await userEvent.type(screen.getByRole("combobox"), "struts");
    expect(
      screen.getAllByRole("menuitem").map((item) => item.textContent?.trim())
    ).toEqual(["Billing API"]);
  });

  it("'N more' unfolds the chips and leaves the menu closed", async () => {
    renderSelect(firstValues(30), { maxExpandedChips: 30 });
    expect(chipNames()).toHaveLength(3);
    await userEvent.click(chips().getByRole("button", { name: "27 more" }));
    expect(chipNames()).toHaveLength(30);
    expect(isMenuOpen()).toBe(false);
  });

  it("'N more' opens the menu when there are too many chips to unfold", async () => {
    renderSelect(firstValues(31), { maxExpandedChips: 30 });
    await userEvent.click(chips().getByRole("button", { name: "28 more" }));
    expect(chipNames()).toHaveLength(3);
    expect(isMenuOpen()).toBe(true);
  });

  it("keeps locked values, whichever way they are removed", async () => {
    renderSelect(["v1", "v2", "v3"], { lockedValues: ["v1"] });
    expect(removeButtons()).toHaveLength(2);
    await userEvent.click(removeButtons()[0]);
    expect(chipNames()).toEqual(["Option 1", "Option 3"]);

    await userEvent.click(clearButton()!);
    expect(chipNames()).toEqual(["Option 1"]);
    expect(clearButton()).toBeNull();

    await userEvent.click(screen.getByRole("combobox"));
    await userEvent.click(
      await screen.findByRole("checkbox", { name: "Option 1" })
    );
    expect(chipNames()).toEqual(["Option 1"]);
  });

  it("removes a chip with Enter, without opening the menu", async () => {
    renderSelect(["v1", "v2"]);
    act(() => removeButtons()[1].focus());
    await userEvent.keyboard("{Enter}");
    expect(chipNames()).toEqual(["Option 1"]);
    expect(isMenuOpen()).toBe(false);
  });

  it("cannot be changed while it is disabled", () => {
    renderSelect(["v1"], { isDisabled: true });
    expect(removeButtons()[0]).toBeDisabled();
    expect(clearButton()).toBeDisabled();
  });
});
