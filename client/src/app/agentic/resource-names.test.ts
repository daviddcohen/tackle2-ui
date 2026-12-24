import { toNewResourceName, toResourceName } from "./resource-names";

it("names a resource after its display name, within what Kubernetes allows", () => {
  expect(toResourceName("Java EE to Quarkus")).toBe("java-ee-to-quarkus");
  expect(toResourceName("  Ünïcode / Café  ")).toBe("unicode-cafe");
  expect(toResourceName("a".repeat(80))).toHaveLength(63);
  expect(() => toNewResourceName("!!!")).toThrow("resource name");
});
