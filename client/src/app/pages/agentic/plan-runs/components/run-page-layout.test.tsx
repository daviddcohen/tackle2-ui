import * as React from "react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";

import { createLocationProbe } from "@app/test-config/location-probe";
import { render, screen, within } from "@app/test-config/test-utils";

import { DetailSection } from "../../components/detail-section";

import {
  RunPageBody,
  RunStatusLine,
  StageApplicationRow,
} from "./run-page-layout";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);
jest.mock("react-router-dom", () => jest.requireActual("react-router-dom"));

/** A section with local state, like an expanded "Show output". */
const Expandable: React.FC = () => {
  const [isExpanded, setExpanded] = React.useState(false);
  return (
    <button type="button" onClick={() => setExpanded(true)}>
      {isExpanded ? "Expanded" : "Collapsed"}
    </button>
  );
};

describe("run page stacks", () => {
  it("keeps a section's state when an earlier child appears", async () => {
    const Page: React.FC<{ hasAlert: boolean }> = ({ hasAlert }) => (
      <RunPageBody>
        {hasAlert && <p>Alert</p>}
        <p>Facts</p>
        <Expandable />
      </RunPageBody>
    );
    const { rerender } = render(<Page hasAlert={false} />);
    await userEvent.click(screen.getByRole("button", { name: "Collapsed" }));

    rerender(<Page hasAlert />);
    expect(screen.getByText("Alert")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Expanded" })).toBeVisible();

    rerender(<Page hasAlert={false} />);
    expect(screen.queryByText("Alert")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Expanded" })).toBeVisible();
  });

  it("keeps a section's state when an earlier section child goes", async () => {
    const Section: React.FC<{ hasDetail: boolean }> = ({ hasDetail }) => (
      <DetailSection title="Activity">
        {hasDetail && <p>Detail</p>}
        <Expandable />
      </DetailSection>
    );
    const { rerender } = render(<Section hasDetail />);
    await userEvent.click(screen.getByRole("button", { name: "Collapsed" }));

    rerender(<Section hasDetail={false} />);
    expect(screen.queryByText("Detail")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Expanded" })).toBeVisible();
  });
});

const renderRow = (applications: { id: number; name: string }[]) => {
  const probe = createLocationProbe();
  const result = render(
    <MemoryRouter initialEntries={["/plan-runs/1/stages/2"]}>
      <StageApplicationRow
        applications={applications}
        runId="1"
        linkCrumbs={[
          { title: "Plan runs", path: "/plan-runs" },
          { title: "Run #1", path: "/plan-runs/1" },
          { title: "Migrate", path: "/plan-runs/1/stages/2" },
        ]}
      />
      <probe.LocationProbe />
    </MemoryRouter>
  );
  return { ...result, location: probe.location };
};

describe("StageApplicationRow", () => {
  it("names one application with the singular label", () => {
    renderRow([{ id: 7, name: "Partner Events API" }]);
    const link = screen.getByRole("link", { name: "Partner Events API" });
    expect(link).toHaveAttribute("href", "/applications/7");
    expect(link.parentElement).toHaveTextContent(
      /^Application: Partner Events API$/
    );
  });

  it("lists several applications with the plural label, joined by commas", () => {
    renderRow([
      { id: 1, name: "Claims Processing" },
      { id: 2, name: "Underwriting Workbench" },
    ]);
    const links = screen.getAllByRole("link");
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      "/applications/1",
      "/applications/2",
    ]);
    expect(links[0].parentElement).toHaveTextContent(
      /^Applications: Claims Processing, Underwriting Workbench$/
    );
  });

  it("keeps the trail on its links", async () => {
    const { location } = renderRow([{ id: 1, name: "Claims Processing" }]);
    await userEvent.click(
      screen.getByRole("link", { name: "Claims Processing" })
    );
    expect(location().pathname).toBe("/applications/1");
    expect(
      (
        location().state as { breadcrumbs: { title: string }[] }
      ).breadcrumbs.map((crumb) => crumb.title)
    ).toEqual(["Plan runs", "Run #1", "Migrate"]);
  });

  it("counts more than five applications in one link to the run, keeping the trail", async () => {
    const { location } = renderRow(
      Array.from({ length: 6 }, (_, index) => ({
        id: index + 1,
        name: `App ${index + 1}`,
      }))
    );
    const link = screen.getByRole("link", { name: "6 applications" });
    expect(link).toHaveAttribute("href", "/plan-runs/1");
    expect(link.parentElement).toHaveTextContent(/^6 applications$/);
    expect(screen.getAllByRole("link")).toHaveLength(1);
    await userEvent.click(link);
    expect(location().pathname).toBe("/plan-runs/1");
    // The run is an ancestor in the trail: the trail is cut back to it.
    expect(
      (
        location().state as { breadcrumbs: { title: string }[] }
      ).breadcrumbs.map((crumb) => crumb.title)
    ).toEqual(["Plan runs"]);
  });

  it("shows the application Select instead of the links in a run on several applications", async () => {
    const onSelect = jest.fn();
    render(
      <MemoryRouter>
        <StageApplicationRow
          applications={[
            { id: 1, name: "Claims Processing" },
            { id: 2, name: "Underwriting Workbench" },
          ]}
          runId="1"
          linkCrumbs={[]}
          selection={{
            selectedId: 2,
            onSelect,
            statuses: new Map([[1, { status: "Failed" }]]),
          }}
        />
      </MemoryRouter>
    );
    expect(screen.queryAllByRole("link")).toHaveLength(0);
    const toggle = screen.getByRole("button", {
      name: "Application: Underwriting Workbench",
    });
    await userEvent.click(toggle);
    const options = within(
      screen.getByRole("listbox", { name: "Applications" })
    ).getAllByRole("option");
    // A status only where the agent run is known.
    expect(options.map((option) => option.textContent)).toEqual([
      "Claims ProcessingFailed",
      "Underwriting Workbench",
    ]);
    expect(options[1]).toHaveAttribute("aria-selected", "true");
    await userEvent.click(options[1]);
    expect(onSelect).not.toHaveBeenCalled();
    await userEvent.click(toggle);
    await userEvent.click(
      screen.getByRole("option", { name: /^Claims Processing/ })
    );
    expect(onSelect).toHaveBeenCalledWith(1);
  });

  it("puts the caller's ref on the Select toggle", () => {
    const toggleRef = React.createRef<HTMLButtonElement>();
    render(
      <MemoryRouter>
        <StageApplicationRow
          applications={[
            { id: 1, name: "Claims Processing" },
            { id: 2, name: "Underwriting Workbench" },
          ]}
          runId="1"
          linkCrumbs={[]}
          selection={{
            selectedId: 1,
            onSelect: jest.fn(),
            statuses: new Map(),
            toggleRef,
          }}
        />
      </MemoryRouter>
    );
    expect(toggleRef.current).toBe(
      screen.getByRole("button", { name: "Application: Claims Processing" })
    );
  });

  it("keeps the link of a run on one application, even with a selection", () => {
    render(
      <MemoryRouter>
        <StageApplicationRow
          applications={[{ id: 7, name: "Partner Events API" }]}
          runId="1"
          linkCrumbs={[]}
          selection={{ selectedId: 7, onSelect: jest.fn() }}
        />
      </MemoryRouter>
    );
    expect(
      screen.getByRole("link", { name: "Partner Events API" })
    ).toBeVisible();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("renders nothing without applications", () => {
    const { container } = renderRow([]);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("RunStatusLine", () => {
  it("announces a new status, not the sentence beside it", () => {
    const { rerender } = render(
      <RunStatusLine status="Running">Started today</RunStatusLine>
    );
    const live = screen.getByText("Running").closest("[aria-live]");
    expect(live).toHaveAttribute("aria-live", "polite");
    expect(live).toHaveAttribute("aria-atomic", "true");
    expect(live).not.toHaveTextContent("Started today");
    rerender(
      <RunStatusLine status="AwaitingApproval">Started today</RunStatusLine>
    );
    // The same region, with the new status in it.
    expect(live).toHaveTextContent("Action required");
  });

  it("takes focus through its focusRef, and only then", () => {
    const focusRef = React.createRef<HTMLDivElement>();
    const { rerender } = render(
      <RunStatusLine status="Running" focusRef={focusRef} />
    );
    focusRef.current?.focus();
    expect(focusRef.current).toHaveFocus();
    expect(focusRef.current).toHaveAttribute("tabindex", "-1");
    rerender(<RunStatusLine status="Running" />);
    expect(
      screen.getByText("Running").closest("[tabindex]")
    ).not.toBeInTheDocument();
  });
});
