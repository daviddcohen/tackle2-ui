import { useState } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import TypeaheadSelect from "../TypeaheadSelect";

const models = [
  { value: "claude-opus-4-1", label: "Claude Opus 4.1" },
  { value: "claude-sonnet-4-6", label: "Claude Sonnet 4.6" },
];

const ModelSelect = ({ options = models }: { options?: typeof models }) => {
  const [value, setValue] = useState<string | undefined>("claude-sonnet-4-6");
  return (
    <>
      <TypeaheadSelect
        toggleId="model"
        options={
          value && !models.some((model) => model.value === value)
            ? [...options, { value, label: value }]
            : options
        }
        value={value}
        onSelect={setValue}
        createOptionLabel={(input) => `Use "${input}"`}
      />
      <button type="button">Elsewhere</button>
      <output>{value}</output>
    </>
  );
};

const retype = async (text: string) => {
  const input = screen.getByRole("combobox");
  await userEvent.clear(input);
  await userEvent.type(input, text);
};
const leave = () =>
  userEvent.click(screen.getByRole("button", { name: "Elsewhere" }));

const expectValue = (value: string, shown: string) => {
  expect(screen.getByRole("status")).toHaveTextContent(value);
  expect(screen.getByRole("combobox")).toHaveValue(shown);
};

describe("TypeaheadSelect", () => {
  it("shows the selected option once the options are loaded", () => {
    const { rerender } = render(<ModelSelect options={[]} />);
    expect(screen.getByRole("combobox")).toHaveValue("");
    rerender(<ModelSelect />);
    expect(screen.getByRole("combobox")).toHaveValue("Claude Sonnet 4.6");
  });

  it("keeps the typed text when the options change", async () => {
    const { rerender } = render(<ModelSelect />);
    await retype("Opu");
    rerender(<ModelSelect options={[...models]} />);
    expect(screen.getByRole("combobox")).toHaveValue("Opu");
  });

  it("offers the typed text as a value of its own", async () => {
    render(<ModelSelect />);
    await retype("my-model");
    await userEvent.click(
      screen.getByRole("option", { name: 'Use "my-model"' })
    );
    expectValue("my-model", "my-model");
  });

  it("takes the typed text with Enter, and when the user leaves the field", async () => {
    render(<ModelSelect />);
    await retype("my-model{Enter}");
    expectValue("my-model", "my-model");
    await retype("other-model");
    await leave();
    expectValue("other-model", "other-model");
    await retype("third-model");
    await userEvent.tab();
    expectValue("third-model", "third-model");
  });

  it("selects the option whose value was typed", async () => {
    render(<ModelSelect />);
    await retype("claude-opus-4-1");
    await leave();
    expectValue("claude-opus-4-1", "Claude Opus 4.1");
  });

  it("keeps the value after a search that was left, and after Escape", async () => {
    render(<ModelSelect />);
    await retype("opus");
    await leave();
    expectValue("claude-sonnet-4-6", "Claude Sonnet 4.6");
    await retype("my-model{Escape}");
    expectValue("claude-sonnet-4-6", "Claude Sonnet 4.6");
  });

  it("cannot be typed in while it is disabled", () => {
    render(
      <TypeaheadSelect
        toggleId="model"
        options={models}
        onSelect={jest.fn()}
        isDisabled
      />
    );
    expect(screen.getByRole("combobox")).toBeDisabled();
  });
});
