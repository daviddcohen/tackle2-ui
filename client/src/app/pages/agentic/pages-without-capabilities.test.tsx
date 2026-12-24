import { type ComponentType } from "react";
import { useIsFetching } from "@tanstack/react-query";
import { BrowserRouter, Route, Routes } from "react-router";

import { AdminPaths, DevPaths } from "@app/Paths";
import {
  controllerObject,
  serveHub,
} from "@app/api/rest/agentic/__fixtures__/hub-server";
import Applications from "@app/pages/applications";
import TargetProfilesPage from "@app/pages/archetypes/target-profiles-page";
import { recordProposedRequests } from "@app/test-config/agentic-stubs";
import { withoutCapabilities } from "@app/test-config/capabilities";
import { render, screen, waitFor } from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import AgentDetail from "./agents/agent-detail/agent-detail";
import { AgentsPage } from "./agents/agents";
import ModelsPage from "./models/models";
import SkillCollectionDetail from "./skills/skill-collection-detail/skill-collection-detail";
import SkillsPage from "./skills/skills";

/*
 * The pages with every capability off, and the controller's own objects for
 * answers. The migration plans, the runs, a
 * skill and an application have this test in their own suites; the
 * providers page is not registered at all (`Routes.test.tsx`), nor in the
 * navigation (`SidebarApp.test.tsx`).
 */

jest.mock("react-router", () => jest.requireActual("react-router"));

jest.mock("@app/Constants", () => ({
  ...jest.requireActual("@app/Constants"),
  isAgenticEnabled: true,
}));

jest.mock("@app/auth", () => ({
  ...jest.requireActual("@app/auth"),
  useHasSomeScopes: () => true,
}));

// As in the inventory's own suite: PF's ESM context, as its CommonJS build.
jest.mock(
  "@patternfly/react-core/dist/esm/components/OverflowMenu/OverflowMenuContext",
  () =>
    jest.requireActual(
      "@patternfly/react-core/dist/js/components/OverflowMenu/OverflowMenuContext"
    )
);

const AGENT = "migration-plan-agent";
const COLLECTION = "java-migration-skills";

const agent = controllerObject("Agent", AGENT);
const collection = controllerObject("SkillCollection", COLLECTION);
const archetype = {
  id: 1,
  name: "Java EE",
  profiles: [{ id: 11, name: "Quarkus 3", generators: [] }],
};

const routes = {
  "GET /hub/agentic/agents": [agent],
  [`GET /hub/agentic/agents/${AGENT}`]: agent,
  "GET /hub/agentic/skills": [controllerObject("SkillCard", "house-rules")],
  "GET /hub/agentic/skillcollections": [collection],
  [`GET /hub/agentic/skillcollections/${COLLECTION}`]: collection,
  "GET /hub/agentic/gateways": [controllerObject("Gateway", "anthropic")],
  "GET /hub/agentic/workflows": [],
  "GET /hub/agentic/workflowruns": [],
  "GET /hub/agentic/agentruns": [],
  "GET /hub/applications": [{ id: 1, name: "Customers" }],
  "GET /hub/archetypes": [archetype],
  "GET /hub/archetypes/1": archetype,
  // What else the inventory reads.
  "GET /hub/assessments": [],
  "GET /hub/businessservices": [],
  "GET /hub/identities": [],
  "GET /hub/tagcategories": [],
  "GET /hub/tasks/report/dashboard": [],
};

const Settled = () => (useIsFetching() === 0 ? <p>Settled</p> : null);

describe("Pages with every capability off", () => {
  it.each<[string, string, string, ComponentType, string]>([
    ["skills", DevPaths.skills, "/skills", SkillsPage, "House Rules"],
    [
      "skill collections",
      DevPaths.skills,
      "/skills?tab=collections",
      SkillsPage,
      COLLECTION,
    ],
    [
      "skill collection",
      DevPaths.skillCollectionDetails,
      `/skills/collections/${COLLECTION}`,
      SkillCollectionDetail,
      "plan",
    ],
    ["agents", DevPaths.agents, "/agents", AgentsPage, AGENT],
    ["agent", DevPaths.agentDetails, `/agents/${AGENT}`, AgentDetail, "plan"],
    ["models", AdminPaths.models, "/models", ModelsPage, "anthropic"],
    [
      "target profiles",
      DevPaths.archetypeTargetProfiles,
      "/archetypes/1/target-profiles",
      TargetProfilesPage,
      "Quarkus 3",
    ],
    [
      "application inventory",
      DevPaths.applications,
      "/applications",
      Applications,
      "Customers",
    ],
  ])(
    "shows the %s and asks no proposed route",
    async (_page, path, url, Page, content) => {
      withoutCapabilities();
      serveHub(routes);
      const proposed = recordProposedRequests(server);
      // The tables keep their state in the window's URL.
      window.history.replaceState(null, "", url);
      render(
        <BrowserRouter>
          <Routes>
            <Route path={path} element={<Page />} />
          </Routes>
          <Settled />
        </BrowserRouter>
      );

      // The inventory is a large page: on a busy machine it takes over a second.
      const atMost = { timeout: 5000 };
      expect(
        (await screen.findAllByText(content, {}, atMost))[0]
      ).toBeInTheDocument();
      await waitFor(
        () => expect(screen.getByText("Settled")).toBeInTheDocument(),
        atMost
      );
      proposed.stop();
      expect(proposed.sent).toEqual([]);
      // Nor is a part of the page missing for a read the Hub refused.
      expect(screen.queryByText("agentic.fetchError.tryAgain")).toBeNull();
    },
    15000
  );
});
