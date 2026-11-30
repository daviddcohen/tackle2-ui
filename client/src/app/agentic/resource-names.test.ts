import { toNewResourceName, toResourceName } from "./resource-names";

describe("toResourceName", () => {
  it("derives Kubernetes resource names from display text", () => {
    expect(toResourceName("Java EE to Quarkus")).toBe("java-ee-to-quarkus");
    expect(toResourceName("  Ünïcode / Café  ")).toBe("unicode-cafe");
    expect(toResourceName("!!!")).toBe("");
    expect(toResourceName("a".repeat(40) + " " + "b".repeat(40))).toHaveLength(
      63
    );
    expect(toResourceName("abc def", 4)).toBe("abc");
  });

  it("maps display names that differ only in case and punctuation to one name", () => {
    expect(toResourceName("Code Migrator")).toBe(
      toResourceName("code-migrator!")
    );
  });
});

describe("toNewResourceName", () => {
  it("builds a create name or explains why it cannot", () => {
    expect(toNewResourceName("Java EE to Quarkus")).toBe("java-ee-to-quarkus");
    expect(() => toNewResourceName("!!!")).toThrow("resource name");
  });
});
