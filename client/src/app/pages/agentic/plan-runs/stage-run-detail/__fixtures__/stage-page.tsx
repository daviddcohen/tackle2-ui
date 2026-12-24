/**
 * What the stage run page tests share: the run and stage fixtures, the
 * stubbed agent runs, transcript and logs, and the page rendered at a
 * stage. Each test file keeps its own jest.mock lines.
 */
import { useEffect } from "react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";

import { DevPaths } from "@app/Paths";
import { PlanRun, StageAgentRun, StageRun } from "@app/agentic";
import type { AgentRun } from "@app/api/agentic/contract";
import {
  TranscriptFixture,
  agenticError,
  recordedUpdate,
  stubAgentic,
} from "@app/test-config/agentic-stubs";
import { render, screen } from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import StageRunDetail from "../stage-run-detail";

export const stage = (
  order: number,
  name: string,
  status: StageRun["status"],
  overrides: Partial<StageRun> = {}
): StageRun => ({
  stageId: String(order),
  name,
  agent: { id: String(order), name: `${name} Agent` },
  instructions: `Do ${name}.\n\nThen report.`,
  requiresApproval: false,
  order,
  status,
  ...overrides,
});

export const CUSTOMERS = { id: 1, name: "Customer Management" };
export const CLAIMS = { id: 2, name: "Claims Processing" };

/** The name of the run the stage page tests open. */
export const RUN_NAME = "java-ee-to-quarkus-x7k2p";

/** A plan run of Java EE to Quarkus, on Customer Management by default. */
export const planRunOf = (
  stageRuns: StageRun[],
  status: PlanRun["status"],
  overrides: Partial<PlanRun> = {}
): PlanRun => ({
  name: RUN_NAME,
  plan: { id: "1", name: "Java EE to Quarkus" },
  application: CUSTOMERS,
  status,
  targetBranch: "konveyor/agentic-migration",
  createdAt: "2026-11-10T10:05:00Z",
  startedAt: stageRuns.some((stageRun) => stageRun.startedAt != null)
    ? "2026-11-10T10:06:00Z"
    : undefined,
  stageRuns,
  ...overrides,
});

/** The run the tests open (`RUN_NAME`), with these stages. */
export const run = (stageRuns: StageRun[], status: PlanRun["status"]) =>
  planRunOf(stageRuns, status);

/** The run held for `reason`. */
export const heldAt = (planRun: PlanRun, reason: string): PlanRun => ({
  ...planRun,
  heldReason: reason,
});

export const useRun = (...planRuns: PlanRun[]) =>
  stubAgentic(server, { planRuns });

/** An empty log for any container asked for. */
export const emptyLog = ({ container }: { container: string }) => ({
  [container]: { text: "" },
});

/** The agent runs of the run (and their resources), or a failure (403: not retried). */
export const useAgentRuns = (agentRuns: StageAgentRun[] | "error") =>
  stubAgentic(server, {
    stageAgentRuns: agentRuns === "error" ? agenticError(403) : agentRuns,
    agentRunResources: ({ name }) => resourceOf(name),
    agentRunTranscripts: () => transcript,
    agentRunLogs: emptyLog,
  });

/** The transcript every agent run serves: its recording status, no lines. */
let transcript: TranscriptFixture = { status: "recording" };
/** Sets the transcript every agent run serves, for one test. */
export const setTranscript = (fixture: TranscriptFixture) => {
  transcript = fixture;
};

/** A recorded transcript line of an ACP update. */
export const recorded = (update: Record<string, unknown>) =>
  recordedUpdate(update, "2026-11-10T10:07:00Z");

export const resourceOf = (name: string): AgentRun => ({
  apiVersion: "konveyor.io/v1alpha1",
  kind: "AgentRun",
  metadata: {
    name,
    namespace: "konveyor-tackle",
    managedFields: [{ manager: "controller" }],
  } as AgentRun["metadata"],
  spec: { agentRef: "code-migrator" } as AgentRun["spec"],
  status: { phase: "Running" } as AgentRun["status"],
});

export const agentRunOf = (
  stageId: string,
  overrides: Partial<StageAgentRun> = {}
): StageAgentRun => ({
  name: `${RUN_NAME}-stage-${stageId}`,
  runId: RUN_NAME,
  stageId,
  phase: "Running",
  podName: `${RUN_NAME}-stage-${stageId}-x7k2p`,
  containers: ["skill-loader", "agent"],
  usage: {
    contextUsed: 121_400,
    contextSize: 200_000,
    peakContextUsed: 168_204,
    compactions: 1,
    inputTokens: 1_240_311,
    outputTokens: 48_204,
    turnsUsed: 14,
    maxTurns: 50,
    cost: 3.42,
    currency: "USD",
    model: "claude-3-7-sonnet",
  },
  ...overrides,
});

/** The page's location, as the router last had it. */
export const probe: {
  search: string;
  location: { pathname: string; state: unknown } | null;
} = { search: "", location: null };
const LocationProbe = () => {
  const { pathname, search, state } = useLocation();
  useEffect(() => {
    probe.search = search;
    probe.location = { pathname, state };
  }, [pathname, search, state]);
  return null;
};

export const renderStage = (stageId: string, search = "", name = RUN_NAME) =>
  render(
    <MemoryRouter
      initialEntries={[`/plan-runs/${name}/stages/${stageId}${search}`]}
    >
      <Routes>
        <Route path={DevPaths.stageRunDetails} element={<StageRunDetail />} />
        <Route path={DevPaths.agentDetails} element={<p>Agent page</p>} />
      </Routes>
      <LocationProbe />
    </MemoryRouter>
  );

/** The value of the fact named `term`: terms and values pair in order. */
export const fact = (term: string) => {
  const index = screen
    .getAllByRole("term")
    .findIndex((candidate) => candidate.textContent?.trim() === term);
  if (index < 0) throw new Error(`No fact "${term}"`);
  return screen.getAllByRole("definition")[index];
};

/** The terms of the page's facts, in order. */
export const factTerms = () =>
  screen.queryAllByRole("term").map((term) => term.textContent?.trim());

/**
 * The attention alerts of the page, by their headings (PatternFly names an
 * inline alert's heading after its variant: "Warning alert: ...").
 */
export const alertHeadings = () =>
  screen.queryAllByRole("heading", { name: /^(Info|Warning|Danger) alert:/ });

export const awaiting = run(
  [
    stage(1, "Prepare proposal", "AwaitingApproval", {
      requiresApproval: true,
      startedAt: "2026-11-10T10:06:00Z",
      awaitingSince: "2026-11-10T10:15:00Z",
      commits: [
        {
          hash: "007a69cafe",
          message: "Prepare proposal: ready",
          stageName: "Prepare proposal",
        },
        {
          hash: "b2c3d4e5f6a1",
          message: "Prepare proposal: notes",
          stageName: "Prepare proposal",
          url: "https://git.example.com/commit/b2c3d4e5f6a1",
        },
      ],
    }),
    stage(2, "Migrate", "Pending"),
  ],
  "AwaitingApproval"
);

/** A run whose first stage runs and whose second waits for it. */
export const running = run(
  [
    stage(1, "Prepare proposal", "Running", {
      startedAt: "2026-11-10T10:06:00Z",
    }),
    stage(2, "Migrate", "Pending"),
  ],
  "Running"
);

// jsdom has no scrollIntoView; tests that stub it get the original back.
const { scrollIntoView: originalScrollIntoView } = Element.prototype;
export const restoreScrollIntoView = () => {
  Element.prototype.scrollIntoView = originalScrollIntoView;
};

/** Before each test: the transcript is recording again. */
export const resetTranscript = () => {
  transcript = { status: "recording" };
};
