import userEvent from "@testing-library/user-event";

import { render, screen } from "@app/test-config/test-utils";

import { SimplePagination } from "../SimplePagination";

const paginationProps = {
  itemCount: 42,
  perPage: 10,
  page: 1,
  onSetPage: jest.fn(),
  onPerPageSelect: jest.fn(),
};

describe("SimplePagination", () => {
  it("opens the per-page menu where menuAppendTo says", async () => {
    const { container } = render(
      <>
        <div data-testid="host" />
        <SimplePagination
          paginationProps={paginationProps}
          isTop
          menuAppendTo={() => screen.getByTestId("host")}
        />
      </>
    );
    // The Cypress tests find the toggle by this id.
    await userEvent.click(
      container.querySelector("#pagination-id-top-toggle")!
    );
    expect(screen.getByTestId("host")).toContainElement(
      await screen.findByRole("menu")
    );
  });

  it("has a name and ids of its own where a page has two", () => {
    const { container } = render(
      <SimplePagination
        paginationProps={paginationProps}
        isTop
        idPrefix="rows"
        widgetId="rows"
        paginationAriaLabel="Rows, top"
      />
    );
    expect(
      screen.getByRole("navigation", { name: "Rows, top" })
    ).toBeInTheDocument();
    expect(container.querySelector("#rows-pagination-top")).not.toBeNull();
    expect(container.querySelector("#rows-top-toggle")).not.toBeNull();
  });
});
