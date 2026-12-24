import { render, screen } from "@app/test-config/test-utils";

import { NoDataEmptyState } from "../NoDataEmptyState";

describe("NoDataEmptyState", () => {
  it("Renders without crashing", () => {
    const wrapper = render(
      <NoDataEmptyState title="my title" description="my description" />
    );
    expect(wrapper).toMatchSnapshot();
  });

  it("offers the next step", () => {
    render(
      <NoDataEmptyState
        title="No agents yet"
        actions={<button type="button">Create agent</button>}
      />
    );
    expect(
      screen.getByRole("button", { name: "Create agent" })
    ).toBeInTheDocument();
  });
});
