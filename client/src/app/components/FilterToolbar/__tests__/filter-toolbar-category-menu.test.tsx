import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Toolbar, ToolbarContent } from "@patternfly/react-core";

import { FilterToolbar, FilterType } from "../FilterToolbar";

const category = (title: string) => ({
  categoryKey: title,
  title,
  type: FilterType.search,
  placeholderText: `Filter by ${title}`,
});

it("lists the filter categories in a menu", async () => {
  render(
    <Toolbar>
      <ToolbarContent>
        <FilterToolbar
          filterCategories={[category("Name"), category("Status")]}
          filterValues={{}}
          setFilterValues={jest.fn()}
        />
      </ToolbarContent>
    </Toolbar>
  );
  await userEvent.click(screen.getByRole("button", { name: "Name" }));
  const menu = await screen.findByRole("menu");
  expect(within(menu).getAllByRole("menuitem")).toHaveLength(2);
});
