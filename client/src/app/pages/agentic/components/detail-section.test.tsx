import * as React from "react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";

import { render, screen } from "@app/test-config/test-utils";

import { DetailSections, LinkLabels } from "./detail-section";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);

describe("DetailSections", () => {
  it("keep what the user opened when an alert appears above", async () => {
    const Output = () => {
      const [isOpen, setOpen] = React.useState(false);
      return (
        <button type="button" onClick={() => setOpen(true)}>
          {isOpen ? "Opened" : "Open"}
        </button>
      );
    };
    const page = (hasAlert: boolean) => (
      <DetailSections>
        {hasAlert && <p>Alert</p>}
        <Output />
      </DetailSections>
    );
    const { rerender } = render(page(false));
    await userEvent.click(screen.getByRole("button", { name: "Open" }));
    rerender(page(true));
    expect(screen.getByText("Alert")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Opened" })).toBeInTheDocument();
  });
});

describe("LinkLabels", () => {
  it("show five links, and the rest on demand", async () => {
    render(
      <MemoryRouter>
        <LinkLabels
          items={[1, 2, 3, 4, 5, 6, 7].map((id) => ({
            id,
            name: `Skill ${id}`,
            to: `/skills/${id}`,
          }))}
        />
      </MemoryRouter>
    );
    expect(screen.getAllByRole("link")).toHaveLength(5);
    expect(screen.getByRole("link", { name: "Skill 1" })).toHaveAttribute(
      "href",
      "/skills/1"
    );
    await userEvent.click(screen.getByRole("button", { name: "2 more" }));
    expect(screen.getAllByRole("link")).toHaveLength(7);
    expect(
      screen.getByRole("button", { name: "Show less" })
    ).toBeInTheDocument();
  });
});
