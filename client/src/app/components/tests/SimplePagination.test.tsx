import { render } from "@app/test-config/test-utils";

import { SimplePagination } from "../SimplePagination";

const paginationProps = {
  itemCount: 42,
  perPage: 10,
  page: 1,
  onSetPage: jest.fn(),
  onPerPageSelect: jest.fn(),
};

describe("SimplePagination", () => {
  // Upstream Cypress selects the per-page toggle as #pagination-id-top-toggle.
  it("keeps the upstream ids without a prefix", () => {
    const { container } = render(
      <SimplePagination paginationProps={paginationProps} isTop />
    );
    expect(container.querySelector("#pagination-top")).toBeInTheDocument();
    expect(
      container.querySelector("#pagination-id-top-toggle")
    ).toBeInTheDocument();
  });

  it("prefixes the container id when given a prefix", () => {
    const { container } = render(
      <SimplePagination
        paginationProps={paginationProps}
        isTop={false}
        idPrefix="agents"
      />
    );
    expect(
      container.querySelector("#agents-pagination-bottom")
    ).toBeInTheDocument();
  });
});
