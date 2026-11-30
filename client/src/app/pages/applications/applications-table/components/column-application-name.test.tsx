jest.unmock("react-router-dom");

import { MemoryRouter } from "react-router-dom";

import { Application } from "@app/api/models";
import { render, screen } from "@app/test-config/test-utils";

import { DecoratedApplication } from "../../useDecoratedApplications";

import { ColumnApplicationName } from "./column-application-name";

const base: Application = {
  id: 1,
  name: "Customer Management",
  migrationWave: null,
  tags: [],
  archetypes: [],
  assessments: [],
};

const application: DecoratedApplication = {
  ...base,
  _: base,
  tasks: {
    exist: false,
    latestHasCanceled: false,
    latestHasFailed: false,
    latestHasQueued: false,
    latestHasRunning: false,
    latestHasSuccess: false,
    latestHasSuccessWithErrors: false,
    currentAnalyzer: undefined,
  },
  tasksByKind: {},
  tasksStatus: "None",
  assessmentStatus: {
    isDirectlyAssessed: false,
    directStatus: "none",
    inheritedStatus: "none",
  },
  isReadyForRetrieveConfigurations: false,
  isReadyForGenerateAssets: false,
  direct: {},
};

const tabStops = (container: HTMLElement) =>
  Array.from(
    container.querySelectorAll<HTMLElement>("a[href], [tabindex]")
  ).filter((element) => element.tabIndex >= 0);

describe("ColumnApplicationName", () => {
  it("is one tab stop, named after the application, when it links to the details", () => {
    const { container } = render(
      <MemoryRouter>
        <ColumnApplicationName
          application={application}
          linkTo={{ to: "/applications/1" }}
        />
      </MemoryRouter>
    );
    const link = screen.getByRole("link", { name: "Customer Management" });
    expect(tabStops(container)).toEqual([link]);
  });

  it("keeps upstream's single focusable name without a link", () => {
    const { container } = render(
      <MemoryRouter>
        <ColumnApplicationName application={application} />
      </MemoryRouter>
    );
    expect(screen.queryByRole("link")).toBeNull();
    expect(tabStops(container).length).toBeLessThanOrEqual(1);
  });
});
