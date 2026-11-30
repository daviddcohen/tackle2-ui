jest.unmock("react-router-dom");

import { ReactNode } from "react";
import { renderHook } from "@testing-library/react";
import { MemoryRouter, type MemoryRouterProps } from "react-router-dom";

import { useEntityBreadcrumbs } from "./useEntityBreadcrumbs";

const fallback = [{ title: "Skills", path: "/skills" }];

const renderAt = (
  location: NonNullable<MemoryRouterProps["initialEntries"]>[number]
) => {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <MemoryRouter initialEntries={[location]}>{children}</MemoryRouter>
  );
  return renderHook(() => useEntityBreadcrumbs("Current", fallback), {
    wrapper,
  });
};

describe("useEntityBreadcrumbs", () => {
  it("uses the fallback trail without history state", () => {
    const { result } = renderAt({ pathname: "/skills/3" });
    expect(result.current.breadcrumbs).toEqual([
      ...fallback,
      { title: "Current" },
    ]);
    expect(result.current.linkCrumbs).toEqual([
      ...fallback,
      { title: "Current", path: "/skills/3" },
    ]);
  });

  it.each(["?from=agent-1", "?from=plan-2", "?fromAgent=2"])(
    "shows the fallback trail for a pasted URL with %s",
    (search) => {
      const { result } = renderAt({ pathname: "/skills/3", search });
      expect(result.current.breadcrumbs).toEqual([
        ...fallback,
        { title: "Current" },
      ]);
    }
  );

  it("uses the trail carried in history state", () => {
    const incoming = [
      { title: "Application inventory", path: "/applications" },
      { title: "Customer Management", path: "/applications/1?tab=skills" },
    ];
    const { result } = renderAt({
      pathname: "/skills/3",
      search: "?tab=usage",
      state: { breadcrumbs: incoming },
    });
    expect(result.current.breadcrumbs).toEqual([
      ...incoming,
      { title: "Current" },
    ]);
    expect(result.current.linkCrumbs).toEqual([
      ...incoming,
      { title: "Current", path: "/skills/3?tab=usage" },
    ]);
  });

  it("links a child with this page appended to the trail", () => {
    const incoming = [{ title: "Agents", path: "/agents" }];
    const { result } = renderAt({
      pathname: "/agents/1",
      state: { breadcrumbs: incoming },
    });
    expect(result.current.to("/skills/3", "?tab=usage")).toEqual({
      to: { pathname: "/skills/3", search: "?tab=usage", hash: "" },
      state: {
        breadcrumbs: [...incoming, { title: "Current", path: "/agents/1" }],
      },
    });
  });
});
