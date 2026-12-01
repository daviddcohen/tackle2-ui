// The shared test setup mocks useLocation; this hook needs the real router.
jest.unmock("react-router-dom");

import * as React from "react";
import { act, renderHook } from "@testing-library/react";
import { BrowserRouter } from "react-router-dom";

import { useUrlParams } from "./useUrlParams";

const renderAt = (url: string, state: unknown = null, basename?: string) => {
  window.history.replaceState(state, "", url);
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
  it("keeps the page path, the other params, the hash and the navigation state", () => {
    const state = {
      usr: { breadcrumbs: [{ title: "Agents", path: "/agents" }] },
      key: "k",
      idx: 0,
    };
    const { result } = renderAt("/applications?other=1#top", state);
    act(() => result.current[1]({ filter: "name" }));
    expect(window.location.pathname).toBe("/applications");
    expect(window.location.hash).toBe("#top");
    const search = new URLSearchParams(window.location.search);
    expect(search.get("filter")).toBe("name");
    expect(search.get("other")).toBe("1");
    expect(window.history.state.usr).toEqual(state.usr);
    expect(result.current[0]).toEqual({ filter: "name" });
  });

  it("keeps the page path under a base path", () => {
    const base = document.createElement("base");
    base.href = "/tackle2-ui/";
    document.head.prepend(base);
    const { result } = renderAt(
      "/tackle2-ui/applications?other=1",
      null,
      "/tackle2-ui"
    );
    act(() => result.current[1]({ filter: "name" }));
    expect(window.location.pathname).toBe("/tackle2-ui/applications");
    const search = new URLSearchParams(window.location.search);
    expect(search.get("filter")).toBe("name");
    expect(search.get("other")).toBe("1");
    expect(result.current[0]).toEqual({ filter: "name" });
  });
});
