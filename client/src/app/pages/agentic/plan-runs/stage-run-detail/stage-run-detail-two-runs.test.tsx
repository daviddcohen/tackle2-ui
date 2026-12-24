import userEvent from "@testing-library/user-event";

import { HubRef, PlanRun, SkillsByStage } from "@app/agentic";
import { stubAgentic } from "@app/test-config/agentic-stubs";
import { screen, waitFor, within } from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import {
  CLAIMS,
  CUSTOMERS,
  RUN_NAME,
  agentRunOf,
  fact,
  planRunOf,
  recorded,
  renderStage,
  resetTranscript,
  restoreScrollIntoView,
  stage,
  useAgentRuns,
  useRun,
} from "./__fixtures__/stage-page";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);
jest.mock("react-router", () => jest.requireActual("react-router"));
jest.mock("@monaco-editor/react", () =>
  jest.requireActual("@app/test-config/fake-monaco-editor")
);
jest.mock("@patternfly/react-log-viewer", () =>
  jest.requireActual("@app/test-config/fake-log-viewer")
);
jest.mock("@app/auth", () => ({
  ...jest.requireActual("@app/auth"),
  useHasSomeScopes: () => true,
}));

afterEach(restoreScrollIntoView);

const CLAIMS_RUN = "java-ee-to-quarkus-b9m4q";

/** The skills of a run's two stages, and those of its application. */
const skillsOf = (application: HubRef): SkillsByStage => {
  const agent = { id: "1", name: "Agent" };
  const skillOf = (id: string, name: string) => ({
    skill: { id, name },
    loadPolicy: "skill" as const,
    from: [{ kind: "agent" as const, agent }],
    excluded: false,
  });
  return {
    stages: [
      {
        order: 1,
        name: "Prepare proposal",
        agent,
        stageId: "1",
        skills: [skillOf("10", "API checklist")],
      },
      {
        order: 2,
        name: "Migrate",
        agent,
        stageId: "2",
        skills: [skillOf("20", "Jakarta namespaces")],
      },
    ],
    everyStage: [
      { application, skills: [skillOf("30", `${application.name} rules`)] },
    ],
  };
};

const runOf = (name: string, application: HubRef): PlanRun =>
  planRunOf(
    [
      stage(1, "Prepare proposal", "Succeeded", {
        startedAt: "2026-11-10T10:06:00Z",
        commits: [
          {
            hash: "aaaa111",
            message: `${application.name} change`,
            stageName: "Prepare proposal",
          },
        ],
      }),
      stage(2, "Migrate", "Running"),
    ],
    "Running",
    {
      name,
      application,
      startLabel: "20261110-100500-k3p9",
      skills: skillsOf(application),
    }
  );

/** One start on two applications: two runs with the same stages. */
beforeEach(() => {
  resetTranscript();
  useRun(runOf(RUN_NAME, CUSTOMERS), runOf(CLAIMS_RUN, CLAIMS));
  useAgentRuns(
    [RUN_NAME, CLAIMS_RUN].map((runId) =>
      agentRunOf("1", {
        name: `${runId}-stage-1`,
        runId,
        phase: "Succeeded",
        podName: `pod-of-${runId}`,
      })
    )
  );
  stubAgentic(server, {
    agentRunTranscripts: ({ name }) => ({
      status: "complete",
      lines: [
        recorded({
          sessionUpdate: "agent_message_chunk",
          content: { type: "text", text: `Working on ${name}` },
        }),
      ],
    }),
    agentRunLogs: ({ name, container }) => ({
      [container]: { text: `log of ${name}\n`, source: "saved" },
    }),
  });
});

describe("a stage of one of two runs started together", () => {
  it("shows its own agent run, commits, transcript and log", async () => {
    Element.prototype.scrollIntoView = jest.fn();
    renderStage("1", "", CLAIMS_RUN);
    await waitFor(() =>
      expect(fact("Pod")).toHaveTextContent(`pod-of-${CLAIMS_RUN}`)
    );
    const commits = screen.getByRole("grid", { name: "Commits" });
    expect(commits).toHaveTextContent("Claims Processing change");
    expect(commits).not.toHaveTextContent("Customer Management change");

    await userEvent.click(screen.getByRole("tab", { name: "Transcript" }));
    expect(
      await screen.findByText(`Working on ${CLAIMS_RUN}-stage-1`)
    ).toBeVisible();
    await userEvent.click(screen.getByRole("tab", { name: "Logs" }));
    expect(
      await screen.findByText(`log of ${CLAIMS_RUN}-stage-1`)
    ).toBeVisible();
  });

  it("shows its own skills, and those of the application for every stage", async () => {
    renderStage("1", "?tab=skills", CLAIMS_RUN);
    const table = await screen.findByRole("grid", { name: "Skills by stage" });
    const headers = await within(table).findAllByRole("rowheader");
    expect(headers.map((header) => header.textContent)).toEqual([
      "Stage 1: Prepare proposal",
      "Every stage",
    ]);
    expect(table).toHaveTextContent("API checklist");
    expect(table).toHaveTextContent("Claims Processing rules");
    expect(table).not.toHaveTextContent("Jakarta namespaces");
    expect(table).not.toHaveTextContent("Customer Management rules");
  });
});
