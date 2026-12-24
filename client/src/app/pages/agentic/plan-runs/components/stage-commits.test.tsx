import { StageRun } from "@app/agentic";
import { render, screen } from "@app/test-config/test-utils";

import { StageCommits } from "./stage-commits";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);

describe("StageCommits", () => {
  it.each<[string, string, Partial<StageRun>]>([
    ["made none", "This stage made no commits.", { commits: [] }],
    ["has none yet", "No commits yet.", { status: "Running", commits: [] }],
    // The server does not report them: never "none".
    ["is not known to have any", "Unavailable", { commits: undefined }],
  ])("says that a stage %s: %s", (_, text, overrides) => {
    render(
      <StageCommits
        stageRun={{
          stageId: "1",
          name: "Migrate",
          agent: { id: "1", name: "Migration Agent" },
          instructions: "",
          requiresApproval: false,
          order: 1,
          status: "Succeeded",
          startedAt: "2026-11-10T10:06:00Z",
          ...overrides,
        }}
      />
    );
    expect(screen.getByText(text)).toBeInTheDocument();
  });
});
