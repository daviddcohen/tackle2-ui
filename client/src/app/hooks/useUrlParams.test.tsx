// The shared test setup mocks useLocation; this hook needs the real router.
jest.unmock("react-router");

import * as React from "react";
import { act, renderHook } from "@testing-library/react";
import { BrowserRouter, MemoryRouter, useLocation } from "react-router";

import { usePersistentState } from "./usePersistentState";
import { useUrlParams } from "./useUrlParams";

const renderAt = (url: string, basename?: string) => {
  window.history.replaceState(null, "", url);
  const wrapper: React.FC<React.PropsWithChildren> = ({ children }) => (
    <BrowserRouter basename={basename}>{children}</BrowserRouter>
  );
  return renderHook(
    () =>
      useUrlParams({
        keys: ["filter"],
        defaultValue: { filter: "" },
        serialize: ({ filter }) => ({ filter: filter || null }),
        deserialize: ({ filter }) => ({ filter: filter ?? "" }),
      }),
    { wrapper }
  );
};

afterEach(() => {
  document.head.querySelectorAll("base").forEach((base) => base.remove());
  window.history.replaceState(null, "", "/");
});

describe("useUrlParams", () => {
  it("keeps the page path, the other params and the hash", () => {
    const { result } = renderAt("/applications?other=1#top");
    act(() => result.current[1]({ filter: "name" }));
    expect(window.location.pathname).toBe("/applications");
    expect(window.location.hash).toBe("#top");
    const search = new URLSearchParams(window.location.search);
    expect(search.get("filter")).toBe("name");
    expect(search.get("other")).toBe("1");
    expect(result.current[0]).toEqual({ filter: "name" });
  });

  it("keeps the page path under a base path", () => {
    const base = document.createElement("base");
    base.href = "/tackle2-ui/";
    document.head.prepend(base);
    const { result } = renderAt(
      "/tackle2-ui/applications?other=1",
      "/tackle2-ui"
    );
    act(() => result.current[1]({ filter: "name" }));
    expect(window.location.pathname).toBe("/tackle2-ui/applications");
    const search = new URLSearchParams(window.location.search);
    expect(search.get("filter")).toBe("name");
    expect(search.get("other")).toBe("1");
    expect(result.current[0]).toEqual({ filter: "name" });
  });

  it("leaves the URL alone for state kept in React state", () => {
    // A table in a modal, over a page whose URL is not document.location's
    // (a MemoryRouter here; in the browser a URL not yet in sorted form).
    const url = "/plans/1?tab=runs&planRuns:pageNumber=2#runs";
    const wrapper: React.FC<React.PropsWithChildren> = ({ children }) => (
      <MemoryRouter initialEntries={[url]}>{children}</MemoryRouter>
    );
    const { result } = renderHook(
      () => {
        usePersistentState({ persistTo: "state", defaultValue: 1 });
        return useLocation();
      },
      { wrapper }
    );
    expect(result.current).toMatchObject({
      pathname: "/plans/1",
      search: "?tab=runs&planRuns:pageNumber=2",
      hash: "#runs",
      key: "default",
    });
  });
});
