import userEvent from "@testing-library/user-event";
import { BrowserRouter } from "react-router";

import { PlanRun } from "@app/agentic";
import { render, screen, waitFor, within } from "@app/test-config/test-utils";

import { runAgainOptions } from "./run-migration-plan-dialog";
import {
  DialogPage,
  dialog,
  filterBy,
  openDialog,
  ownViews,
  planRef,
  rowNames,
  serve,
  waitForRows,
} from "./run-migration-plan-modal.helpers";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);
jest.mock("react-router", () => jest.requireActual("react-router"));
let mockCanRun = true;
jest.mock("@app/auth", () => ({
  ...jest.requireActual("@app/auth"),
  useHasSomeScopes: () => mockCanRun,
}));
jest.setTimeout(30000);

describe("useRunMigrationPlanDialog", () => {
  afterEach(() => {
    mockCanRun = true;
    window.history.replaceState(null, "", "/");
  });

  it("leaves the page's URL and history alone", async () => {
    serve({ migrations: ownViews });
    const pageUrl = "/migration-plans/a?tab=runs&planRuns:pageNumber=2#runs";
    window.history.replaceState(null, "", pageUrl);
    const { length } = window.history;
    render(
      <BrowserRouter>
        <DialogPage options={{ plan: planRef }} />
      </BrowserRouter>
    );
    openDialog();
    await waitForRows();
    await filterBy("Name");
    await userEvent.keyboard("Claims{Enter}");
    await waitFor(() => expect(rowNames()).toHaveLength(2));
    await userEvent.click(
      within(dialog()).getByRole("button", { name: "Cancel" })
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const { pathname, search, hash } = window.location;
    expect(`${pathname}${search}${hash}`).toBe(pageUrl);
    expect(window.history).toHaveLength(length);
  });

  it("cannot be opened without the scope to run", () => {
    mockCanRun = false;
    render(
      <BrowserRouter>
        <DialogPage options={{ plan: planRef }} />
      </BrowserRouter>
    );
    expect(screen.queryByRole("button", { name: "Open" })).toBeNull();
  });
});

describe("runAgainOptions", () => {
  it("is each application's latest run: its plan, target profile and exclusions", () => {
    const run = (applicationId: number, fields: Partial<PlanRun>): PlanRun => ({
      name: "run",
      plan: planRef,
      application: { id: applicationId, name: `App ${applicationId}` },
      status: "Failed",
      targetBranch: "konveyor/quarkus",
      createdAt: "2026-12-08T10:00:00Z",
      stageRuns: [],
      ...fields,
    });
    const profile = { id: 12, name: "OpenJDK 21" };
    const older = {
      plan: { id: "old", name: "Old" },
      createdAt: "2026-12-07T10:00:00Z",
    };
    expect(
      runAgainOptions([
        run(1, { targetProfile: profile }),
        run(1, older),
        run(2, {
          targetProfile: null,
          excludedSkills: [{ id: "jakarta", name: "Jakarta" }],
        }),
        run(3, {}),
        run(4, { application: undefined }),
      ])
    ).toEqual({
      rerun: new Map([
        [1, { plan: planRef, targetProfile: profile, excludedSkills: [] }],
        [
          2,
          { plan: planRef, targetProfile: null, excludedSkills: ["jakarta"] },
        ],
        [3, { plan: planRef, excludedSkills: [] }],
      ]),
    });
  });
});
