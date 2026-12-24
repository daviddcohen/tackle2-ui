import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw/http";

import { Tracker } from "@app/api/models";
import {
  fireEvent,
  render,
  screen,
  waitFor,
} from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import { TrackerForm } from "./tracker-form";

describe("TrackerForm", () => {
  it("rejects the name of another instance, also with spaces around it", async () => {
    server.use(
      http.get("/hub/trackers", () =>
        HttpResponse.json([{ id: 1, name: "Team Jira" } as Tracker])
      ),
      http.get("/hub/identities", () => HttpResponse.json([]))
    );
    render(
      <TrackerForm onClose={jest.fn()} addUpdatingTrackerId={jest.fn()} />
    );

    const name = screen.getByRole("textbox", { name: /Instance name/ });
    await userEvent.type(name, "  Team Jira  ");
    expect(await screen.findByText(/this name already exists/)).toBeVisible();

    await userEvent.type(name, "2");
    expect(screen.queryByText(/this name already exists/)).toBeNull();
  });

  it("stays open with the Hub's error when a save fails, and closes when it works", async () => {
    const tracker = {
      id: 1,
      name: "Team Jira",
      url: "https://jira.example.com",
      kind: "jira-cloud",
      identity: { id: 2, name: "Jira token" },
    } as Tracker;
    let isRefused = true;
    server.use(
      http.get("/hub/trackers", () => HttpResponse.json([tracker])),
      http.get("/hub/identities", () => HttpResponse.json([])),
      http.put("/hub/trackers/1", () =>
        isRefused
          ? HttpResponse.json({ error: "Not reachable" }, { status: 500 })
          : new HttpResponse(null, { status: 204 })
      )
    );
    const onClose = jest.fn();
    render(
      <TrackerForm
        tracker={tracker}
        onClose={onClose}
        addUpdatingTrackerId={jest.fn()}
      />
    );
    const name = screen.getByRole("textbox", { name: /Instance name/ });
    await userEvent.type(name, " 2");
    // userEvent.click would leave the field first, which validates the form and
    // disables the button for a moment.
    const save = screen.getByRole("button", { name: "submit" });
    await waitFor(() => expect(save).toBeEnabled());
    fireEvent.click(save);
    expect(await screen.findByText(/Not reachable/)).toBeVisible();
    expect(name).toHaveValue("Team Jira 2");
    expect(onClose).not.toHaveBeenCalled();

    isRefused = false;
    await waitFor(() => expect(save).toBeEnabled());
    fireEvent.click(save);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });
});
