import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";

import { createLocationProbe } from "@app/test-config/location-probe";
import { render, screen, waitFor } from "@app/test-config/test-utils";

import {
  EntityDetailActions,
  EntityDetailActionsProps,
  EntityDetailLoading,
  EntityDetailUnavailable,
} from "./entity-detail";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);
jest.mock("react-router", () => jest.requireActual("react-router"));

describe("EntityDetailActions", () => {
  const onEdit = jest.fn();
  const onTest = jest.fn();
  const onDelete = jest.fn();
  beforeEach(() => jest.clearAllMocks());

  const openMenu = async (props: EntityDetailActionsProps) => {
    render(<EntityDetailActions {...props} />);
    await userEvent.click(screen.getByRole("button", { name: "Actions" }));
  };
  const item = (name: string) => screen.getByRole("menuitem", { name });

  const expectDisabled = async (name: string, reason: string) => {
    await userEvent.hover(item(name));
    expect(await screen.findByText(reason)).toBeInTheDocument();
    await userEvent.click(item(name));
    await userEvent.unhover(item(name));
    await waitFor(() => expect(screen.queryByText(reason)).toBeNull());
  };

  it("lists Edit, the page's own actions and Delete", async () => {
    await openMenu({
      onEdit,
      onDelete,
      items: [{ key: "test", label: "Test agent", onClick: onTest }],
    });
    expect(
      screen.getAllByRole("menuitem").map((entry) => entry.textContent)
    ).toEqual(["Edit", "Test agent", "Delete"]);
    await userEvent.click(item("Test agent"));
    expect(onTest).toHaveBeenCalled();
  });

  it("leaves out what the user may not do, and the whole menu when nothing is left", async () => {
    await openMenu({ onEdit });
    expect(screen.queryByRole("menuitem", { name: "Delete" })).toBeNull();
    const { container } = render(<EntityDetailActions />);
    expect(container).toBeEmptyDOMElement();
  });

  it("disables an action with its reason", async () => {
    await openMenu({
      items: [
        {
          key: "test",
          label: "Test agent",
          onClick: onTest,
          disabledReason: "It has no model.",
        },
      ],
      onDelete,
      deleteDisabledReason: "Used by 2 migration plans.",
    });
    await expectDisabled("Test agent", "It has no model.");
    await expectDisabled("Delete", "Used by 2 migration plans.");
    [onTest, onDelete].forEach((action) =>
      expect(action).not.toHaveBeenCalled()
    );
  });

  it("lets nobody edit or delete what Konveyor manages", async () => {
    await openMenu({
      onEdit,
      onDelete,
      deleteDisabledReason: "Used by 2 migration plans.",
      managedReason: "Managed by Konveyor.",
    });
    await expectDisabled("Edit", "Managed by Konveyor.");
    await expectDisabled("Delete", "Managed by Konveyor.");
    expect(onEdit).not.toHaveBeenCalled();
    expect(onDelete).not.toHaveBeenCalled();
  });
});

describe("a detail page without its entity", () => {
  const probe = createLocationProbe();
  const breadcrumbs = [
    { title: "Agents", path: "/agents" },
    { title: "Agent" },
  ];
  const unavailable = {
    breadcrumbs,
    notFoundTitle: "Agent not found",
    notFoundBody: "This agent may have been deleted.",
    backLabel: "Back to agents",
    backPath: "/agents",
  };
  const open = (page: React.ReactElement) => {
    render(
      <MemoryRouter initialEntries={["/agents/99"]}>
        {page}
        <probe.LocationProbe />
      </MemoryRouter>
    );
    expect(screen.getByRole("link", { name: "Agents" })).toBeInTheDocument();
  };

  it("keeps the breadcrumb while it loads", () => {
    open(<EntityDetailLoading breadcrumbs={breadcrumbs} />);
    expect(screen.getByText("Loading")).toBeInTheDocument();
  });

  it("leads back to the list when it does not exist", async () => {
    open(<EntityDetailUnavailable {...unavailable} isNotFound />);
    expect(
      screen.getByRole("heading", { name: "Agent not found" })
    ).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Back to agents" })
    );
    expect(probe.location().pathname).toBe("/agents");
  });

  it("shows the Hub's answer, with Try again, when the read failed", async () => {
    const onRetry = jest.fn();
    open(
      <EntityDetailUnavailable
        {...unavailable}
        isNotFound={false}
        error={new Error("etcdserver: request timed out")}
        onRetry={onRetry}
      />
    );
    expect(
      screen.getByText("etcdserver: request timed out")
    ).toBeInTheDocument();
    expect(screen.queryByText("Agent not found")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalled();
  });
});
