import userEvent from "@testing-library/user-event";
import { ActionsColumn, Table, Tbody, Td, Tr } from "@patternfly/react-table";

import { render, screen } from "@app/test-config/test-utils";

import { deleteActionProps } from "./action-props";

describe("a disabled action in a row's menu", () => {
  it("says why, also from the keyboard, and does nothing", async () => {
    const onDelete = jest.fn();
    render(
      <Table aria-label="Rows">
        <Tbody>
          <Tr>
            <Td isActionCell>
              <ActionsColumn
                items={[
                  {
                    title: "Delete",
                    onClick: onDelete,
                    ...deleteActionProps("Used by 2 agents.", "row-1-delete"),
                  },
                ]}
              />
            </Td>
          </Tr>
        </Tbody>
      </Table>
    );
    await userEvent.click(screen.getByRole("button", { name: "Kebab toggle" }));
    const item = screen.getByRole("menuitem", { name: "Delete" });
    expect(item).toHaveAttribute("aria-disabled", "true");
    expect(item).toHaveAccessibleDescription("Used by 2 agents.");

    item.focus();
    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      "Used by 2 agents."
    );
    await userEvent.click(item);
    expect(onDelete).not.toHaveBeenCalled();
  });
});
