import userEvent from "@testing-library/user-event";
import { AxiosError, AxiosHeaders } from "axios";
import { MemoryRouter } from "react-router-dom";

import { createLocationProbe } from "@app/test-config/location-probe";
import { render, screen } from "@app/test-config/test-utils";

import {
  EntityDetailActions,
  EntityDetailLoading,
  EntityDetailUnavailable,
} from "./entity-detail";

// The location probe needs the real useLocation, which setupTests stubs.
jest.mock("react-router-dom", () => jest.requireActual("react-router-dom"));

const openMenu = async () => {
  const user = userEvent.setup();
  await user.click(
    screen.getByRole("button", { name: "agentic.common.actions" })
  );
  return user;
};

const menuEntries = () =>
  Array.from(screen.getByRole("menu").querySelectorAll(":scope > li")).map(
    (li) => (li.getAttribute("role") === "separator" ? "---" : li.textContent)
  );

describe("EntityDetailActions", () => {
  it("lists Edit, then the items, a separator and Delete", async () => {
    const onTest = jest.fn();
    render(
      <EntityDetailActions
        items={[{ key: "test", label: "Test agent", onClick: onTest }]}
        onEdit={jest.fn()}
        onDelete={jest.fn()}
      />
    );
    const user = await openMenu();

    expect(menuEntries()).toEqual([
      "actions.edit",
      "Test agent",
      "---",
      "actions.delete",
    ]);

    await user.click(screen.getByRole("menuitem", { name: "Test agent" }));
    expect(onTest).toHaveBeenCalledTimes(1);
  });

  it("keeps working without items", async () => {
    const onEdit = jest.fn();
    render(<EntityDetailActions onEdit={onEdit} onDelete={jest.fn()} />);
    const user = await openMenu();

    expect(menuEntries()).toEqual(["actions.edit", "---", "actions.delete"]);
    await user.click(screen.getByRole("menuitem", { name: "actions.edit" }));
    expect(onEdit).toHaveBeenCalledTimes(1);
  });

  it("shows only the entries whose handler is passed", async () => {
    const { unmount } = render(<EntityDetailActions onEdit={jest.fn()} />);
    await openMenu();
    expect(menuEntries()).toEqual(["actions.edit"]);
    unmount();

    render(<EntityDetailActions onDelete={jest.fn()} />);
    await openMenu();
    expect(menuEntries()).toEqual(["actions.delete"]);
  });

  it("renders nothing when no entry remains", () => {
    render(<EntityDetailActions />);
    expect(
      screen.queryByRole("button", {
        name: "agentic.common.actions",
      })
    ).not.toBeInTheDocument();
  });

  it("marks Delete as danger only when it is enabled", async () => {
    const { unmount } = render(
      <EntityDetailActions onEdit={jest.fn()} onDelete={jest.fn()} />
    );
    await openMenu();
    expect(
      screen.getByRole("menuitem", { name: "actions.delete" }).closest("li")
    ).toHaveClass("pf-m-danger");
    unmount();

    const onDelete = jest.fn();
    render(
      <EntityDetailActions
        onEdit={jest.fn()}
        onDelete={onDelete}
        deleteDisabledReason="Used by 2 migration plans."
      />
    );
    const user = await openMenu();
    const deleteItem = screen.getByRole("menuitem", { name: "actions.delete" });
    expect(deleteItem).toHaveAttribute("aria-disabled", "true");
    expect(deleteItem.closest("li")).not.toHaveClass("pf-m-danger");
    await user.click(deleteItem);
    expect(onDelete).not.toHaveBeenCalled();
  });

  it("disables Edit and Delete with the managed reason, leaving the items", async () => {
    const onEdit = jest.fn();
    const onDelete = jest.fn();
    const onTest = jest.fn();
    render(
      <EntityDetailActions
        items={[{ key: "test", label: "Test agent", onClick: onTest }]}
        onEdit={onEdit}
        onDelete={onDelete}
        deleteDisabledReason="Used by 2 migration plans."
        managedReason="Managed by Konveyor."
      />
    );
    const user = await openMenu();

    const editItem = screen.getByRole("menuitem", { name: "actions.edit" });
    const deleteItem = screen.getByRole("menuitem", { name: "actions.delete" });
    expect(editItem).toHaveAttribute("aria-disabled", "true");
    expect(deleteItem).toHaveAttribute("aria-disabled", "true");
    expect(deleteItem.closest("li")).not.toHaveClass("pf-m-danger");
    await user.click(editItem);
    await user.click(deleteItem);
    expect(onEdit).not.toHaveBeenCalled();
    expect(onDelete).not.toHaveBeenCalled();

    // The managed reason wins over the in-use reason.
    await user.hover(deleteItem);
    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      "Managed by Konveyor."
    );

    await user.click(screen.getByRole("menuitem", { name: "Test agent" }));
    expect(onTest).toHaveBeenCalledTimes(1);
  });

  it("disables Edit alone with its own reason, leaving Delete", async () => {
    const onEdit = jest.fn();
    const onDelete = jest.fn();
    render(
      <EntityDetailActions
        onEdit={onEdit}
        onDelete={onDelete}
        editDisabledReason="Its skills come from an image."
      />
    );
    const user = await openMenu();

    const editItem = screen.getByRole("menuitem", { name: "actions.edit" });
    expect(editItem).toHaveAttribute("aria-disabled", "true");
    await user.click(editItem);
    expect(onEdit).not.toHaveBeenCalled();
    await user.hover(editItem);
    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      "Its skills come from an image."
    );
    const deleteItem = screen.getByRole("menuitem", { name: "actions.delete" });
    expect(deleteItem).not.toHaveAttribute("aria-disabled", "true");
    await user.click(deleteItem);
    expect(onDelete).toHaveBeenCalledTimes(1);
  });

  it("disables an item with its reason, keeping it in the menu", async () => {
    const onRun = jest.fn();
    render(
      <EntityDetailActions
        items={[
          {
            key: "run",
            label: "Run migration plan",
            onClick: onRun,
            disabledReason: "No applications use this plan.",
          },
        ]}
      />
    );
    const user = await openMenu();

    const runItem = screen.getByRole("menuitem", {
      name: "Run migration plan",
    });
    expect(runItem).toHaveAttribute("aria-disabled", "true");
    await user.click(runItem);
    expect(onRun).not.toHaveBeenCalled();
    await user.hover(runItem);
    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      "No applications use this plan."
    );
  });
});

const trail = [{ title: "Agents", path: "/agents" }, { title: "Agent" }];

describe("EntityDetailLoading", () => {
  it("keeps the trail with the noun leaf and shows a title skeleton", () => {
    render(
      <MemoryRouter>
        <EntityDetailLoading breadcrumbs={trail} />
      </MemoryRouter>
    );
    expect(screen.getByRole("link", { name: "Agents" })).toBeInTheDocument();
    expect(screen.getByText("Agent")).toHaveAttribute("aria-current", "page");
    expect(screen.getAllByText("terms.loading").length).toBeGreaterThan(0);
  });
});

describe("EntityDetailUnavailable", () => {
  const props = {
    breadcrumbs: trail,
    notFoundTitle: "Agent not found",
    notFoundBody:
      "This agent may have been deleted, or the link is out of date.",
    backLabel: "Back to agents",
    backPath: "/agents",
  };

  it("offers the way back to the list when the entity is not found", async () => {
    const probe = createLocationProbe();
    render(
      <MemoryRouter initialEntries={["/agents/99"]}>
        <EntityDetailUnavailable {...props} isNotFound />
        <probe.LocationProbe />
      </MemoryRouter>
    );
    expect(
      screen.getByRole("heading", { level: 1, name: "Agent not found" })
    ).toBeInTheDocument();
    expect(screen.getByText(props.notFoundBody)).toBeInTheDocument();
    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "Back to agents" }));
    expect(probe.location().pathname).toBe("/agents");
  });

  it("reports an API failure as an error, not as not found", () => {
    render(
      <MemoryRouter>
        <EntityDetailUnavailable {...props} isNotFound={false} />
      </MemoryRouter>
    );
    // The trail stays, with the noun leaf, above the shared error state.
    expect(screen.getByRole("link", { name: "Agents" })).toBeInTheDocument();
    expect(screen.getByText("Agent")).toHaveAttribute("aria-current", "page");
    expect(
      screen.getByRole("heading", { name: "message.unableToConnect" })
    ).toBeInTheDocument();
    expect(screen.queryByText("Agent not found")).not.toBeInTheDocument();
    // No retry and no way back (parity with the other error states).
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("shows what the Hub answered, with Try again, for a failed agentic read", async () => {
    const onRetry = jest.fn();
    render(
      <MemoryRouter>
        <EntityDetailUnavailable
          {...props}
          isNotFound={false}
          error={
            new AxiosError(
              "Request failed with status code 500",
              AxiosError.ERR_BAD_RESPONSE,
              undefined,
              undefined,
              {
                status: 500,
                statusText: "",
                data: { error: "etcdserver: request timed out" },
                headers: {},
                config: { headers: new AxiosHeaders() },
              }
            )
          }
          onRetry={onRetry}
        />
      </MemoryRouter>
    );
    expect(screen.getByRole("link", { name: "Agents" })).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "agentic.fetchError.title" })
    ).toBeInTheDocument();
    expect(
      screen.getByText("etcdserver: request timed out")
    ).toBeInTheDocument();
    expect(screen.queryByText("message.unableToConnect")).toBeNull();
    await userEvent
      .setup()
      .click(
        screen.getByRole("button", { name: "agentic.fetchError.tryAgain" })
      );
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
