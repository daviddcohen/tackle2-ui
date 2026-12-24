jest.unmock("react-router");

import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw/http";
import { MemoryRouter } from "react-router";

import { Application, Assessment, Questionnaire } from "@app/api/models";
import { NotificationsContext } from "@app/components/NotificationsContext";
import {
  createMockNotifications,
  render,
  screen,
  waitFor,
} from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import AssessmentActionsTable from "./assessment-actions-table";

const questionnaire = {
  id: 1,
  name: "Cloud readiness",
  required: true,
} as Questionnaire;
const application: Application = {
  id: 2,
  name: "Order Service",
  migrationWave: null,
};
const assessment = {
  id: 3,
  name: "Cloud readiness",
  status: "started",
  questionnaire: { id: 1, name: "Cloud readiness" },
  application: { id: 2, name: "Order Service" },
  sections: [],
} as unknown as Assessment;

/** The bin has no name. */
const bin = () => screen.getByRole("button", { name: "" });

describe("The bin of an assessment", () => {
  it("cannot be pressed again while the Hub deletes the assessment", async () => {
    let answer = () => {};
    const held = new Promise<void>((resolve) => (answer = resolve));
    const deletes = jest.fn();
    let assessments = [assessment];
    server.use(
      http.get("/hub/questionnaires", () => HttpResponse.json([questionnaire])),
      http.get("/hub/applications/2/assessments", () =>
        HttpResponse.json(assessments)
      ),
      http.delete("/hub/assessments/3", async () => {
        deletes();
        await held;
        assessments = [];
        return new HttpResponse(null, { status: 204 });
      })
    );
    const notifications = createMockNotifications();
    render(
      <NotificationsContext.Provider value={notifications}>
        <MemoryRouter initialEntries={["/applications/assessment-actions/2"]}>
          <AssessmentActionsTable application={application} />
        </MemoryRouter>
      </NotificationsContext.Provider>
    );
    await screen.findByRole("button", { name: "Continue" });

    await userEvent.click(bin());
    await waitFor(() => expect(deletes).toHaveBeenCalled());
    expect(bin()).toBeDisabled();
    await userEvent.click(bin());

    answer();
    await waitFor(() =>
      expect(notifications.pushNotification).toHaveBeenCalled()
    );
    expect(deletes).toHaveBeenCalledTimes(1);
  });
});
