import { MemoryRouter, Route, Routes } from "react-router";

import { DevPaths } from "@app/Paths";
import { AgentTestRun } from "@app/agentic";
import {
  FakeWebSocket,
  installFakeWebSocket,
  mintNonces,
  recordedRunUpdates,
} from "@app/queries/agentic/__fixtures__/acp-socket";
import { stubAgentic } from "@app/test-config/agentic-stubs";
import { withCapabilities } from "@app/test-config/capabilities";
import { act, render, screen, waitFor } from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import TestRunDetail from "./test-run-detail";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);
jest.mock("react-router", () => jest.requireActual("react-router"));
// react-markdown is ESM only; the transcript passes it messages verbatim.
jest.mock("react-markdown", () => ({
  __esModule: true,
  default: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="markdown">{children}</div>
  ),
}));

jest.mock("@app/auth", () => ({
  ...jest.requireActual("@app/auth"),
  useHasSomeScopes: () => true,
}));

installFakeWebSocket();

const testRun: AgentTestRun = {
  id: "9003",
  agent: { id: "2", name: "Code Migrator" },
  application: { id: 5, name: "Inventory Service" },
  task: "Apply the conversion patterns to the service layer.",
  phase: "Running",
  startedAt: "2026-09-19T11:00:00Z",
  acpReady: true,
};

describe("TestRunDetail without recorded transcripts", () => {
  it("shows what the agent does, and keeps it when the run ends", async () => {
    // No recorded transcripts, the live session instead.
    withCapabilities({ agentRunTranscript: false });
    mintNonces();
    stubAgentic(server, { agentTestRuns: [testRun] });
    render(
      <MemoryRouter initialEntries={["/agents/2/test-runs/9003"]}>
        <Routes>
          <Route
            path={DevPaths.agentTestRunDetails}
            element={<TestRunDetail />}
          />
        </Routes>
      </MemoryRouter>
    );
    // The first render is slow on a busy machine.
    await waitFor(
      () =>
        expect(FakeWebSocket.sockets[0]?.sent[0]?.method).toBe("initialize"),
      { timeout: 3000 }
    );
    act(() =>
      recordedRunUpdates.forEach((frame) =>
        FakeWebSocket.sockets[0].receive(frame)
      )
    );
    expect(
      await screen.findByText("Done: the echo steps ran.")
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /echo step-1/ })
    ).toBeInTheDocument();

    // The next read says that the run succeeded.
    stubAgentic(server, {
      agentTestRuns: [{ ...testRun, phase: "Succeeded", acpReady: false }],
    });
    act(() => {
      window.dispatchEvent(new Event("focus"));
    });
    expect(
      await screen.findByText(
        "The run ended. This transcript is not kept after you leave the page."
      )
    ).toBeInTheDocument();
    expect(screen.getByText("Done: the echo steps ran.")).toBeInTheDocument();
  });
});
