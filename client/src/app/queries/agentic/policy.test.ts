import { isUsableId } from ".";

describe("agentic query policy", () => {
  it("only enables detail queries for usable ids", () => {
    expect(isUsableId("2")).toBe(true);
    expect(isUsableId("java-ee-to-quarkus")).toBe(true);
    [undefined, null, "", " ", "NaN", "undefined", "null"].forEach((id) =>
      expect(isUsableId(id)).toBe(false)
    );
  });
});
