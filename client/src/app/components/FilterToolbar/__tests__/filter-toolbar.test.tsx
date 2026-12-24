import { useState } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PopperOptions, Toolbar, ToolbarContent } from "@patternfly/react-core";

import {
  FilterCategory,
  FilterToolbar,
  FilterType,
  IFilterValues,
} from "../FilterToolbar";

const KINDS = [
  { value: "a", label: "Alpha" },
  { value: "b", label: "Beta" },
];

const FilteredPage = ({
  initialValues = {},
  kinds = KINDS,
  popperProps,
}: {
  initialValues?: IFilterValues<string>;
  kinds?: typeof KINDS;
  popperProps?: PopperOptions;
}) => {
  const [filterValues, setFilterValues] = useState(initialValues);
  const categories: FilterCategory<unknown, string>[] = [
    {
      categoryKey: "kind",
      title: "Kind",
      type: FilterType.multiselect,
      selectOptions: kinds,
    },
    {
      categoryKey: "status",
      title: "Status",
      type: FilterType.select,
      selectOptions: [{ value: "c", label: "Gamma" }],
    },
  ];
  return (
    <Toolbar clearAllFilters={() => setFilterValues({})}>
      <ToolbarContent>
        <FilterToolbar
          filterCategories={categories}
          filterValues={filterValues}
          setFilterValues={setFilterValues}
          popperProps={popperProps}
        />
      </ToolbarContent>
    </Toolbar>
  );
};

const click = (name: string) =>
  userEvent.click(screen.getByRole("button", { name }));
const chips = () => screen.queryByRole("list", { name: "Kind" });

describe("FilterToolbar", () => {
  it("shows the first filter's chip while the filters are collapsed", async () => {
    render(<FilteredPage />);
    await click("Show Filters");
    await userEvent.click(screen.getByRole("combobox"));
    await userEvent.click(
      await screen.findByRole("checkbox", { name: "Alpha" })
    );
    expect(chips()).toHaveTextContent("Alpha");
  });

  it("shows the chip of a filter from the URL once its options are loaded", async () => {
    const initialValues = { kind: ["a"] };
    const { rerender } = render(
      <FilteredPage initialValues={initialValues} kinds={[]} />
    );
    await click("Show Filters");
    expect(chips()).toBeNull();
    rerender(<FilteredPage initialValues={initialValues} />);
    expect(chips()).toHaveTextContent("Alpha");
  });

  it("opens every menu where appendTo says", async () => {
    render(
      <>
        <div data-testid="host" />
        <FilteredPage
          popperProps={{ appendTo: () => screen.getByTestId("host") }}
        />
      </>
    );
    const host = screen.getByTestId("host");
    await userEvent.click(screen.getByRole("combobox"));
    expect(host).toContainElement(await screen.findByRole("menu"));
    await userEvent.keyboard("{Escape}");

    await userEvent.click(screen.getAllByRole("button", { name: "Kind" })[0]);
    const status = await screen.findByRole("menuitem", { name: "Status" });
    expect(host).toContainElement(status);
    await userEvent.click(status);

    await click("Select");
    expect(host).toContainElement(await screen.findByRole("listbox"));
  });
});
