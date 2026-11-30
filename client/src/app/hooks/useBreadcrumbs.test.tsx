jest.unmock("react-router-dom");

import * as React from "react";
import { act, renderHook } from "@testing-library/react";
import { MemoryRouter, type MemoryRouterProps } from "react-router-dom";

import { createLocationProbe } from "@app/test-config/location-probe";

import { breadcrumbTo, useBreadcrumbs } from "./useBreadcrumbs";
import { useUrlParams } from "./useUrlParams";

describe("contextual breadcrumbs", () => {
  const trail = [
    { title: "Inventory", path: "/applications?filters=java&page=2" },
    { title: "Application", path: "/applications/7?tab=plan-runs" },
    { title: "Run", path: "/plan-runs/3" },
    { title: "Skill", path: "/skills/4?tab=associations" },
  ];

  it("restores the ancestor view and removes descendants on a cross-entity cycle", () => {
    const destination = breadcrumbTo("/applications/7", "?tab=skills", trail);
    expect(destination).toEqual({
      to: { pathname: "/applications/7", search: "?tab=plan-runs", hash: "" },
      state: { breadcrumbs: trail.slice(0, 1) },
    });
  });

  it("keeps different selected drawers distinct while recognizing the same entity across tab changes", () => {
    const entries = [
      { title: "Archetypes", path: "/archetypes?ar:page=2" },
      { title: "Archetype", path: "/archetypes?ar:activeItem=4&ar:tab=2" },
    ];
    expect(
      breadcrumbTo("/archetypes", "?ar:activeItem=4", entries).state.breadcrumbs
    ).toEqual(entries.slice(0, 1));
    expect(
      breadcrumbTo("/archetypes", "?ar:activeItem=5", entries).state.breadcrumbs
    ).toEqual(entries);
  });

  it("keeps one application's stage page distinct from another's", () => {
    const entries = [
      { title: "Application A", path: "/applications/1?tab=migration" },
      { title: "Review", path: "/plan-runs/1/stages/2?application=1" },
      { title: "Run", path: "/plan-runs/1" },
    ];
    const toB = breadcrumbTo(
      "/plan-runs/1/stages/2",
      "?application=2",
      entries
    );
    expect(toB.to.search).toBe("?application=2");
    expect(toB.state.breadcrumbs).toEqual(entries);
    const toA = breadcrumbTo(
      "/plan-runs/1/stages/2",
      "?application=1",
      entries
    );
    expect(toA.state.breadcrumbs).toEqual(entries.slice(0, 1));
    // A link that names no application returns to the stage page as it was.
    const toStage = breadcrumbTo("/plan-runs/1/stages/2", "", entries);
    expect(toStage.to.search).toBe("?application=1");
    expect(toStage.state.breadcrumbs).toEqual(entries.slice(0, 1));
  });

  it("cuts back to a single-application run's stage page reached again with an application named", () => {
    // The stages table links without ?application=; the Migration tab names it.
    const entries = [
      { title: "Run", path: "/plan-runs/1" },
      { title: "Review", path: "/plan-runs/1/stages/2?tab=yaml" },
      { title: "Application A", path: "/applications/1?tab=migration" },
    ];
    const back = breadcrumbTo(
      "/plan-runs/1/stages/2",
      "?application=1",
      entries
    );
    expect(back.state.breadcrumbs).toEqual(entries.slice(0, 1));
    expect(back.to.pathname).toBe("/plan-runs/1/stages/2");
    expect(new URLSearchParams(back.to.search).get("application")).toBe("1");
    expect(new URLSearchParams(back.to.search).get("tab")).toBe("yaml");
  });

  it("keeps profile anchors in the destination and does not confuse different profiles", () => {
    const entry = {
      title: "Target profile",
      path: "/archetypes/4/target-profiles#target-profile-41",
    };
    const destination = breadcrumbTo(
      "/archetypes/4/target-profiles#target-profile-42",
      "",
      [entry]
    );
    expect(destination.to.hash).toBe("#target-profile-42");
    expect(destination.state.breadcrumbs).toEqual([entry]);
  });

  it("captures the actual URL and carries a flat trail without nesting location state", () => {
    const { result } = renderHook(() => useBreadcrumbs("Skill", []), {
      wrapper: ({ children }) => (
        <MemoryRouter
          initialEntries={[
            {
              pathname: "/skills/4",
              search: "?tab=associations",
              hash: "#details",
              state: { breadcrumbs: trail.slice(0, 3), unrelated: "retained" },
            },
          ]}
        >
          {children}
        </MemoryRouter>
      ),
    });
    expect(result.current.linkCrumbs.at(-1)).toEqual({
      title: "Skill",
      path: "/skills/4?tab=associations#details",
    });
    expect(result.current.to("/agents/2").state.breadcrumbs).toHaveLength(4);
    expect(result.current.breadcrumbs.at(-1)).toEqual({ title: "Skill" });
  });

  it("ignores malformed and external ancestor paths", () => {
    const { result } = renderHook(() => useBreadcrumbs("Skill", []), {
      wrapper: ({ children }) => (
        <MemoryRouter
          initialEntries={[
            {
              pathname: "/skills/4",
              state: {
                breadcrumbs: [
                  null,
                  { title: "External", path: "//example.com" },
                  { title: "Missing", path: 7 },
                  trail[0],
                ],
              },
            },
          ]}
        >
          {children}
        </MemoryRouter>
      ),
    });
    expect(result.current.breadcrumbs).toEqual([trail[0], { title: "Skill" }]);
  });

  it("URL-backed table and tab changes preserve all location state and the anchor", () => {
    const state = {
      breadcrumbs: trail.slice(0, 3),
      unrelated: { selection: 7 },
    };
    const probe = createLocationProbe();
    const { result } = renderHook(
      () =>
        useUrlParams<string, "", "tab">({
          keys: ["tab"],
          defaultValue: "details",
          serialize: (tab) => ({ tab }),
          deserialize: ({ tab }) => tab ?? "details",
        }),
      {
        wrapper: ({ children }) => (
          <MemoryRouter
            initialEntries={[
              {
                pathname: "/skills/4",
                search: "?tab=details",
                hash: "#details",
                state,
              },
            ]}
          >
            {children}
            <probe.LocationProbe />
          </MemoryRouter>
        ),
      }
    );
    act(() => result.current[1]("associations"));
    expect(probe.location().state).toEqual(state);
    expect(probe.location().hash).toBe("#details");
    expect(probe.location().search).toBe("?tab=associations");
  });
});

const fallback = [{ title: "Skills", path: "/skills" }];

const renderAt = (
  location: NonNullable<MemoryRouterProps["initialEntries"]>[number]
) => {
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <MemoryRouter initialEntries={[location]}>{children}</MemoryRouter>
  );
  return renderHook(() => useBreadcrumbs("Current", fallback), {
    wrapper,
  });
};

describe("useBreadcrumbs", () => {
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
