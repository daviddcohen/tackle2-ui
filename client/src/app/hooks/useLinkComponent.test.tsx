import * as React from "react";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { Button } from "@patternfly/react-core";

import { useLinkComponent } from "./useLinkComponent";

jest.mock("react-router", () => jest.requireActual("react-router"));

const PlansButton: React.FC = () => (
  <Button component={useLinkComponent({ pathname: "/plans" })}>Plans</Button>
);

it("keeps the link and its focus when the page renders again", () => {
  const { rerender } = render(<PlansButton />, { wrapper: MemoryRouter });
  const link = screen.getByRole("link", { name: "Plans" });
  expect(link).toHaveAttribute("href", "/plans");
  link.focus();
  rerender(<PlansButton />);
  expect(link).toHaveFocus();
});
