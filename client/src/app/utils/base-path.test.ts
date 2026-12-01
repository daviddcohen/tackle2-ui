import { getBasePath, getRouterBasename, withBasePath } from "./base-path";

const setBaseHref = (href: string | null) => {
  document.head.querySelectorAll("base").forEach((base) => base.remove());
  if (href !== null) {
    const base = document.createElement("base");
    base.href = href;
    document.head.prepend(base);
  }
};

afterEach(() => {
  setBaseHref(null);
  window.history.replaceState(null, "", "/");
});

describe("base path helpers", () => {
  it("defaults to the origin root without a <base> element", () => {
    window.history.replaceState(null, "", "/applications/1");
    expect(getBasePath()).toBe("/");
    expect(getRouterBasename()).toBe("");
    expect(withBasePath("mockServiceWorker.js")).toBe("/mockServiceWorker.js");
  });

  it("returns the root for <base href='/'>", () => {
    setBaseHref("/");
    expect(getBasePath()).toBe("/");
    expect(getRouterBasename()).toBe("");
    expect(withBasePath("locales/en/translation.json")).toBe(
      "/locales/en/translation.json"
    );
  });

  it("follows a subpath <base href> on any page", () => {
    setBaseHref("/tackle2-ui/");
    window.history.replaceState(null, "", "/tackle2-ui/migration-plans/p1");
    expect(getBasePath()).toBe("/tackle2-ui/");
    expect(getRouterBasename()).toBe("/tackle2-ui");
    expect(withBasePath("mockServiceWorker.js")).toBe(
      "/tackle2-ui/mockServiceWorker.js"
    );
  });
});
