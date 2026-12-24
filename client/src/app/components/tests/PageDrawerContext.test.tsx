import { render, screen } from "@app/test-config/test-utils";

import { focusDrawerHead } from "../PageDrawerContext";

describe("an opened drawer", () => {
  it("takes focus on its title, or on its head when it has none", () => {
    render(
      <>
        <div data-testid="titled" tabIndex={-1}>
          <h2>Spring Boot Application</h2>
        </div>
        <div data-testid="untitled" tabIndex={-1} />
      </>
    );
    focusDrawerHead(screen.getByTestId("titled"));
    expect(screen.getByRole("heading")).toHaveFocus();
    focusDrawerHead(screen.getByTestId("untitled"));
    expect(screen.getByTestId("untitled")).toHaveFocus();
  });
});
