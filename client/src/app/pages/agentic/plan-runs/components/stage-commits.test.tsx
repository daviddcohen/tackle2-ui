import { StageRun } from "@app/agentic";
import { withCapabilities } from "@app/test-config/capabilities";
import { render, screen } from "@app/test-config/test-utils";

import { StageCommits } from "./stage-commits";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);

const stageRun = (overrides: Partial<StageRun>): StageRun => ({
  stageId: "1",
  name: "Migrate",
  agent: { id: "1", name: "Migration Agent" },
  instructions: "",
  requiresApproval: false,
  order: 1,
  status: "Succeeded",
  startedAt: "2026-11-10T10:06:00Z",
  ...overrides,
});

describe("StageCommits", () => {
  it("has no section on a server that reports no stage commits", () => {
    withCapabilities({ runResults: false });
    render(<StageCommits stageRun={stageRun({ commits: undefined })} />);
    expect(screen.queryByRole("heading", { name: /Commits/ })).toBeNull();
    expect(screen.queryByText("Unavailable")).toBeNull();
  });

  it("lists the commits with a count", () => {
    render(
      <StageCommits
        stageRun={stageRun({
          commits: [
            {
              hash: "a1b2c3d",
              message: "Replace javax imports",
              stageName: "x",
            },
          ],
        })}
      />
    );
    expect(
      screen.getByRole("heading", { level: 2, name: "Commits (1)" })
    ).toBeInTheDocument();
    expect(screen.getByText("Replace javax imports")).toBeInTheDocument();
  });

  it("says a finished stage made none when it reports an empty list", () => {
    render(<StageCommits stageRun={stageRun({ commits: [] })} />);
    expect(screen.getByText("This stage made no commits.")).toBeInTheDocument();
    expect(screen.queryByText("Unavailable")).toBeNull();
  });

  it("says none yet for a stage still running with an empty list", () => {
    render(
      <StageCommits stageRun={stageRun({ status: "Running", commits: [] })} />
    );
    expect(screen.getByText("No commits yet.")).toBeInTheDocument();
  });

  it("reads Unavailable, never none, when the server does not report them", () => {
    render(<StageCommits stageRun={stageRun({ commits: undefined })} />);
    expect(
      screen.getByRole("heading", { level: 2, name: "Commits" })
    ).toBeInTheDocument();
    expect(screen.getByText("Unavailable")).toBeInTheDocument();
    expect(screen.queryByText("This stage made no commits.")).toBeNull();
  });

  it("says none yet for an agent run that has not started, reported or not", () => {
    render(
      <StageCommits
        stageRun={stageRun({ status: "Running", commits: undefined })}
        phase="Pending"
      />
    );
    expect(screen.getByText("No commits yet.")).toBeInTheDocument();
  });

  it("says none yet for an application whose agent has not started, whatever another one committed", () => {
    render(
      <StageCommits
        stageRun={stageRun({
          status: "Running",
          commits: [
            {
              hash: "a",
              message: "For Customers",
              stageName: "x",
              application: { id: 1, name: "Customers" },
            },
          ],
        })}
        applicationId={2}
        phase="Pending"
      />
    );
    expect(
      screen.getByRole("heading", { level: 2, name: "Commits" })
    ).toBeInTheDocument();
    expect(screen.getByText("No commits yet.")).toBeInTheDocument();
    expect(screen.queryByText("For Customers")).toBeNull();
  });

  it("shows only the selected application's commits", () => {
    render(
      <StageCommits
        stageRun={stageRun({
          commits: [
            {
              hash: "a",
              message: "For Customers",
              stageName: "x",
              application: { id: 1, name: "Customers" },
            },
            {
              hash: "b",
              message: "For Claims",
              stageName: "x",
              application: { id: 2, name: "Claims" },
            },
          ],
        })}
        applicationId={2}
      />
    );
    expect(screen.getByText("For Claims")).toBeInTheDocument();
    expect(screen.queryByText("For Customers")).toBeNull();
  });
});
