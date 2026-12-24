import { getActiveItemDerivedState } from "./getActiveItemDerivedState";

describe("the item shown in a table's drawer", () => {
  const selected = { id: 0, name: "Selected" };
  const another = { id: 2, name: "Another" };
  const activeItem = (activeItemItems: (typeof selected)[]) =>
    getActiveItemDerivedState({
      idProperty: "id",
      activeItemState: { activeItemId: 0, setActiveItemId: jest.fn() },
      currentPageItems: [another],
      activeItemItems,
    }).activeItem;

  it("stays when a filter or another page hides its row", () => {
    expect(activeItem([selected, another])).toEqual(selected);
  });

  it("goes when the item was deleted", () => {
    expect(activeItem([another])).toBeNull();
  });
});
