import * as React from "react";
import { onlineManager } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router";

import { DevPaths } from "@app/Paths";
import type { PlanRun } from "@app/agentic";
import ApplicationDetail from "@app/pages/applications/application-detail/application-detail";
import TargetProfilesPage from "@app/pages/archetypes/target-profiles-page";
import { stubAgentic } from "@app/test-config/agentic-stubs";
import { act, render, screen } from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import AgentDetail from "./agents/agent-detail/agent-detail";
import TestRunDetail from "./agents/test-run-detail/test-run-detail";
import PlanRunDetail from "./plan-runs/plan-run-detail/plan-run-detail";
import StageRunDetail from "./plan-runs/stage-run-detail/stage-run-detail";
import PlanDetailsPage from "./plans/plan-details/plan-details";
import SkillCollectionDetail from "./skills/skill-collection-detail/skill-collection-detail";
import SkillDetail from "./skills/skill-detail/skill-detail";

/*
 * Every detail page opened while the browser is offline: its first read is
 * paused, without an answer, so the page loads. Only a 404 says not found.
 */

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);
jest.mock("react-router", () => jest.requireActual("react-router"));
jest.mock("@app/Constants", () => ({
  ...jest.requireActual("@app/Constants"),
  isAgenticEnabled: true,
}));
jest.mock("@app/auth", () => ({
  ...jest.requireActual("@app/auth"),
  useHasSomeScopes: () => true,
}));
jest.mock("@monaco-editor/react", () =>
  jest.requireActual("@app/test-config/fake-monaco-editor")
);
jest.mock("@patternfly/react-log-viewer", () =>
  jest.requireActual("@app/test-config/fake-log-viewer")
);
// ESM only.
jest.mock("react-markdown", () => ({ __esModule: true, default: () => null }));
// Not the subject, and it pulls in ESM-only modules.
jest.mock(
  "@app/pages/applications/application-detail-drawer/tab-details-content",
  () => ({ TabDetailsContent: () => null })
);

const renderPage = (path: string, url: string, Page: React.ComponentType) => {
  // A table's URL state writes from the document's location.
  window.history.replaceState(null, "", url);
  render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path={path} element={<Page />} />
      </Routes>
    </MemoryRouter>
  );
};

beforeEach(() => onlineManager.setOnline(false));
afterEach(() => {
  onlineManager.setOnline(true);
  window.history.replaceState(null, "", "/");
});

describe("Detail pages opened offline", () => {
  it.each<[string, string, string, React.ComponentType]>([
    ["agent", DevPaths.agentDetails, "/agents/7", AgentDetail],
    [
      "test run",
      DevPaths.agentTestRunDetails,
      "/agents/7/test-runs/9",
      TestRunDetail,
    ],
    [
      "migration plan",
      DevPaths.migrationPlanDetails,
      "/migration-plans/1",
      PlanDetailsPage,
    ],
    ["plan run", DevPaths.planRunDetails, "/plan-runs/run-1", PlanRunDetail],
    [
      "stage",
      DevPaths.stageRunDetails,
      "/plan-runs/run-1/stages/s1",
      StageRunDetail,
    ],
    ["skill", DevPaths.skillDetails, "/skills/1", SkillDetail],
    [
      "skill collection",
      DevPaths.skillCollectionDetails,
      "/skills/collections/1",
      SkillCollectionDetail,
    ],
    [
      "application",
      DevPaths.applicationDetails,
      "/applications/1",
      ApplicationDetail,
    ],
    [
      "archetype",
      DevPaths.archetypeTargetProfiles,
      "/archetypes/1/target-profiles",
      TargetProfilesPage,
    ],
  ])("the %s page loads", async (_name, path, url, Page) => {
    renderPage(path, url, Page);
    await act(async () => {});
    expect(screen.queryByRole("heading", { name: /not found/ })).toBeNull();
    // The archetype's page loads in its table.
    expect(
      screen.queryByText("Loading") ?? screen.getByRole("progressbar")
    ).toBeInTheDocument();
  });

  it("shows the plan run once the browser is online", async () => {
    const planRun: PlanRun = {
      name: "run-1",
      plan: { id: "1", name: "Java EE to Quarkus" },
      application: { id: 1, name: "Customer Management" },
      status: "Succeeded",
      targetBranch: "konveyor/migration",
      createdAt: "2026-11-10T10:05:00Z",
      stageRuns: [],
    };
    stubAgentic(server, { planRuns: [planRun] });
    renderPage(DevPaths.planRunDetails, "/plan-runs/run-1", PlanRunDetail);
    await act(async () => {});
    act(() => onlineManager.setOnline(true));
    expect(await screen.findAllByRole("tab")).not.toHaveLength(0);
  });
});
