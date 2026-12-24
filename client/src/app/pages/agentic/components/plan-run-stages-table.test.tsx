import { MemoryRouter } from "react-router";

import { PlanRun, StageRun } from "@app/agentic";
import { render, screen, within } from "@app/test-config/test-utils";

import { PlanRunStagesTable } from "./plan-run-stages-table";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);

const stageRun = (overrides: Partial<StageRun> & Pick<StageRun, "order">) =>
  ({
    stageId: `s${overrides.order}`,
    name: `Stage ${overrides.order}`,
    agent: { id: `${overrides.order}`, name: `Agent ${overrides.order}` },
    instructions: "",
    requiresApproval: false,
    status: "Pending",
    ...overrides,
  }) as StageRun;

/** Inventory Service's run, with these stages. */
const planRun = (
  stageRuns: StageRun[],
  status: PlanRun["status"] = "Running"
): PlanRun => ({
  name: "java-ee-to-quarkus-x7k2p",
  plan: { id: "1", name: "Java EE to Quarkus" },
  application: { id: 7, name: "Inventory Service" },
  status,
  createdAt: "2026-11-10T10:05:00Z",
  stageRuns,
});

const renderTable = (run: PlanRun) =>
  render(
    <MemoryRouter>
      <PlanRunStagesTable planRun={run} />
    </MemoryRouter>
  );

const headers = () =>
  screen.getAllByRole("columnheader").map((header) => header.textContent);
const rows = () =>
  screen
    .getAllByRole("row")
    .slice(1)
    .map((row) =>
      within(row)
        .getAllByRole("cell")
        .map((cell) => cell.textContent)
    );

describe("PlanRunStagesTable", () => {
  it("lists the run's stages in order, each cell its own stage's, with no Context column", () => {
    renderTable(
      planRun([
        stageRun({ order: 2, name: "Migrate" }),
        stageRun({
          order: 1,
          name: "Prepare proposal",
          status: "Succeeded",
          startedAt: "2026-11-10T10:06:00Z",
          completedAt: "2026-11-10T10:15:00Z",
        }),
      ])
    );
    expect(headers()).toEqual([
      "#",
      "Stage",
      "Agent",
      "Status",
      "Started",
      "Duration",
    ]);
    expect(rows()).toEqual([
      [
        "1",
        "Prepare proposal",
        "Agent 1",
        "Succeeded",
        "2026-11-10 10:06",
        "9m",
      ],
      // A stage not reached says "Not started" once, under Started.
      ["2", "Migrate", "Agent 2", "Pending", "Not started", ""],
    ]);
  });

  it("says Not run for a stage the ended run never reached", () => {
    renderTable(
      planRun(
        [
          stageRun({
            order: 1,
            status: "Failed",
            startedAt: "2026-11-10T10:06:00Z",
            completedAt: "2026-11-10T10:08:00Z",
          }),
          stageRun({ order: 2 }),
        ],
        "Failed"
      )
    );
    expect(rows().map((row) => row[3])).toEqual(["Failed", "Not run"]);
  });
});
