import * as React from "react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";

import { render, screen, within } from "@app/test-config/test-utils";

import { SkillUsageModal } from "./skill-usage-modal";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);
jest.mock("react-router", () => jest.requireActual("react-router"));

const items = Array.from({ length: 163 }, (_, index) => ({
  id: index + 1,
  name: `Plan ${index + 1}`,
}));

const renderModal = () => {
  render(
    <MemoryRouter>
      <SkillUsageModal
        title="Migration plans"
        description="Migration plans that use Secure coding checklist."
        items={items}
        onClose={jest.fn()}
      >
        {(pageItems, noDataEmptyState) =>
          pageItems.length > 0 ? (
            <ul>
              {pageItems.map(({ id, name }) => (
                <li key={id}>{name}</li>
              ))}
            </ul>
          ) : (
            noDataEmptyState
          )
        }
      </SkillUsageModal>
    </MemoryRouter>
  );
  return { dialog: screen.getByRole("dialog"), user: userEvent.setup() };
};

/** The names on the page, without the pagination's own lists. */
const names = () =>
  screen.queryAllByText(/^Plan \d+$/).map((item) => item.textContent);

describe("SkillUsageModal", () => {
  it("pages ten at a time to the last item", async () => {
    const { dialog, user } = renderModal();

    expect(names()).toEqual(items.slice(0, 10).map(({ name }) => name));
    await user.click(
      within(dialog).getByRole("button", { name: "Go to last page" })
    );
    expect(names()).toEqual(["Plan 161", "Plan 162", "Plan 163"]);
  });

  it("searches by name on Enter, and clears a search without a match", async () => {
    const { dialog, user } = renderModal();
    const search = within(dialog).getByPlaceholderText("Filter by name");

    await user.type(search, "plan 16{Enter}");
    expect(names()).toEqual([
      "Plan 16",
      "Plan 160",
      "Plan 161",
      "Plan 162",
      "Plan 163",
    ]);

    await user.type(search, "0000{Enter}");
    expect(
      within(dialog).getByRole("heading", { name: "No results found" })
    ).toBeInTheDocument();
    await user.click(
      within(dialog).getAllByRole("button", { name: "Clear all filters" })[0]
    );
    expect(names()).toHaveLength(10);
  });
});
