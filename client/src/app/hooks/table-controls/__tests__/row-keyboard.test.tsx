import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { Table, Tbody, Td, Tr } from "@patternfly/react-table";

import { render, screen } from "@app/test-config/test-utils";

import { useLocalTableControls } from "../useLocalTableControls";

const items = [{ id: 1, name: "First" }];

const ClickableRow = ({
  onRowClick,
  onButtonClick,
}: {
  onRowClick: () => void;
  onButtonClick: () => void;
}) => {
  const {
    propHelpers: { tableProps, getTrProps, getTdProps },
  } = useLocalTableControls({
    tableName: "keyboard-test",
    idProperty: "id",
    items,
    columnNames: { name: "Name" },
    isActiveItemEnabled: true,
  });
  return (
    <Table {...tableProps} aria-label="Rows">
      <Tbody>
        <Tr {...getTrProps({ item: items[0], onRowClick })}>
          <Td {...getTdProps({ columnKey: "name" })}>
            <a href="#details">First</a>
            <button onClick={onButtonClick}>Row actions</button>
          </Td>
        </Tr>
      </Tbody>
    </Table>
  );
};

describe("a clickable table row, from the keyboard", () => {
  const onRowClick = jest.fn();
  const onButtonClick = jest.fn();
  beforeEach(() => {
    jest.clearAllMocks();
    render(
      <MemoryRouter>
        <ClickableRow onRowClick={onRowClick} onButtonClick={onButtonClick} />
      </MemoryRouter>
    );
  });

  it("opens with Enter and Space", async () => {
    screen.getByRole("row").focus();
    await userEvent.keyboard("{Enter}");
    expect(onRowClick).toHaveBeenCalledTimes(1);
    await userEvent.keyboard(" ");
    expect(onRowClick).toHaveBeenCalledTimes(2);
  });

  it("leaves the keys of its buttons and links to them", async () => {
    screen.getByRole("button", { name: "Row actions" }).focus();
    await userEvent.keyboard("{Enter} ");
    expect(onButtonClick).toHaveBeenCalledTimes(2);
    screen.getByRole("link", { name: "First" }).focus();
    await userEvent.keyboard("{Enter}");
    expect(onRowClick).not.toHaveBeenCalled();
  });
});
