import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw/http";

import { Tracker } from "@app/api/models";
import { render, screen } from "@app/test-config/test-utils";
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
});
