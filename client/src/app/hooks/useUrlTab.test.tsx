import * as React from "react";
import { act, renderHook } from "@testing-library/react";
import { MemoryRouter } from "react-router";

import { createLocationProbe } from "@app/test-config/location-probe";

import { useUrlTab } from "./useUrlTab";

jest.mock("react-router", () => jest.requireActual("react-router"));

const probe = createLocationProbe();
const renderAt = (url: string) => {
  const wrapper: React.FC<React.PropsWithChildren> = ({ children }) => (
    <MemoryRouter initialEntries={[url]}>
      {children}
      <probe.LocationProbe />
    </MemoryRouter>
  );
  return renderHook(() => useUrlTab(["overview", "runs"], "overview"), {
    wrapper,
  }).result;
};

describe("useUrlTab", () => {
  it("opens the tab named in the URL, else the default one", () => {
    expect(renderAt("/plans/1?tab=runs").current[0]).toBe("runs");
    expect(renderAt("/plans/1?tab=bogus").current[0]).toBe("overview");
  });

  it("writes the chosen tab to the URL and keeps the other parameters", () => {
    const result = renderAt("/plans/1?other=1");
    act(() => result.current[1]("runs"));
    expect(result.current[0]).toBe("runs");
    expect(probe.location().search).toBe("?other=1&tab=runs");
  });
});
