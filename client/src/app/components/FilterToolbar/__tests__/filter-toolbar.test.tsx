import { useState } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Toolbar, ToolbarContent } from "@patternfly/react-core";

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
}: {
  initialValues?: IFilterValues<string>;
  kinds?: typeof KINDS;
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
});
