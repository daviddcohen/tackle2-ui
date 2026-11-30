import { MemoryRouter } from "react-router-dom";

import { render, screen, within } from "@app/test-config/test-utils";

import { ApplicationStagesTable } from "./application-stages-table";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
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

describe("ApplicationStagesTable", () => {
  it("shows plain stage names, the summary line and completion", () => {
    render(
      <MemoryRouter>
        <ApplicationStagesTable
          stages={[
            {
              stageName: "Prepare proposal",
              phase: "Failed",
              summary: "Error: Unable to resolve dependency tree.",
              completedAt: "2026-11-10T10:15:00Z",
            },
            { stageName: "Migrate", phase: "AwaitingApproval" },
            { stageName: "Validate", phase: "Pending" },
          ]}
        />
      </MemoryRouter>
    );

    expect(headers()).toEqual(["#", "Stage", "Status", "Completed"]);
    expect(rows()).toEqual([
      [
        "1",
        "Prepare proposalError: Unable to resolve dependency tree.",
        "Failed",
        "2026-11-10 10:15",
      ],
      ["2", "Migrate", "Action required", "Not finished"],
      ["3", "Validate", "Pending", "Not started"],
    ]);
    // Execution rows carry no stage id: never a link by name.
    expect(screen.queryAllByRole("link")).toHaveLength(0);
  });

  it("reads Unavailable, never Not available, for an ended stage without its time", () => {
    render(
      <MemoryRouter>
        <ApplicationStagesTable
          stages={[{ stageName: "Migrate", phase: "Succeeded" }]}
        />
      </MemoryRouter>
    );
    expect(rows()[0][3]).toBe("Unavailable");
  });
});
