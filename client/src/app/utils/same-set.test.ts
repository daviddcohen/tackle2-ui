import { isSameSet } from "./utils";

describe("isSameSet", () => {
  it("compares the ids, whatever their order or repeats", () => {
    expect(isSameSet(["1", "1", "2"], ["2", "1"])).toBe(true);
    expect(isSameSet(["1"], ["1", "2"])).toBe(false);
    expect(isSameSet(["1", "2"], ["1", "1"])).toBe(false);
  });
});
