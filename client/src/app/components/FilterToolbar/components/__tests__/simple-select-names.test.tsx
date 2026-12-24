import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import SimpleSelect from "../SimpleSelect";

it("names the toggle and the list of options", async () => {
  render(
    <SimpleSelect
      toggleId="kind"
      options={[{ value: "a", label: "Alpha" }]}
      value="a"
      onSelect={jest.fn()}
      ariaLabel="Kind"
      toggleAriaLabel="Kind: Alpha"
    />
  );
  await userEvent.click(screen.getByRole("button", { name: "Kind: Alpha" }));
  expect(
    await screen.findByRole("listbox", { name: "Kind" })
  ).toBeInTheDocument();
});
