import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw/http";
import { MemoryRouter } from "react-router";

import { AssessmentWithSectionOrder } from "@app/api/models";
import { NotificationsContext } from "@app/components/NotificationsContext";
import {
  createMockNotifications,
  render,
  screen,
  waitFor,
} from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import { AssessmentWizard } from "../assessment-wizard";

jest.mock(
  "../../assessment-stakeholders-form/assessment-stakeholders-form",
  () => ({
    AssessmentStakeholdersForm: () => null,
    combineAndGroupStakeholderRefs: () => [
      { id: 1, name: "Jane Doe", group: "Stakeholder" },
    ],
  })
);

const completeAssessment: AssessmentWithSectionOrder = {
  id: 1,
  name: "assessment",
  description: "",
  application: { id: 1, name: "app" },
  questionnaire: { id: 1, name: "questionnaire" },
  status: "complete",
  risk: "green",
  thresholds: {},
  riskMessages: { green: "", red: "", unknown: "", yellow: "" },
  stakeholders: [{ id: 1, name: "Jane Doe" }],
  sections: [
    {
      name: "Section 1",
      order: 1,
      comment: "initial note",
      questions: [
        {
          text: "Question 1",
          order: 1,
          sectionOrder: 1,
          answers: [{ order: 1, text: "Yes", risk: "green", selected: true }],
        },
      ],
    },
  ],
};

const startedAssessment: AssessmentWithSectionOrder = {
  ...completeAssessment,
  status: "started",
  sections: completeAssessment.sections.map((section) => ({
    ...section,
    questions: [
      ...section.questions,
      {
        text: "Question 2",
        order: 2,
        sectionOrder: 1,
        answers: [{ order: 1, text: "No", risk: "red", selected: false }],
      },
    ],
  })),
};

describe("AssessmentWizard", () => {
  const originalScrollIntoView = Element.prototype.scrollIntoView;

  beforeAll(() => {
    // jsdom does not implement scrollIntoView
    Element.prototype.scrollIntoView = jest.fn();
  });

  afterAll(() => {
    Element.prototype.scrollIntoView = originalScrollIntoView;
  });

  it("enables the save buttons when only a section comment is changed", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <AssessmentWizard assessment={completeAssessment} onClose={jest.fn()} />
      </MemoryRouter>
    );

    await user.click(
      await screen.findByRole("button", { name: "actions.next" })
    );

    const comments = await screen.findByRole("textbox", { name: "comments" });
    const save = screen.getByRole("button", { name: "actions.save" });
    const saveAndReview = screen.getByRole("button", {
      name: "actions.saveAndReview",
    });
    expect(comments).toHaveValue("initial note");
    expect(save).toBeDisabled();
    expect(saveAndReview).toBeDisabled();

    await user.type(comments, "!");
    expect(save).toBeEnabled();
    expect(saveAndReview).toBeEnabled();

    await user.type(comments, "{Backspace}");
    expect(comments).toHaveValue("initial note");
    expect(save).toBeDisabled();
    expect(saveAndReview).toBeDisabled();
  });

  it.each([
    ["actions.save", completeAssessment, "Failed to save."],
    ["actions.saveAndReview", completeAssessment, "Failed to save."],
    ["actions.saveAsDraft", startedAssessment, "Failed to save as a draft."],
  ])(
    "keeps the answers when %s fails, and closes once it succeeds",
    async (action, assessment, failure) => {
      const user = userEvent.setup();
      const onClose = jest.fn();
      const notifications = createMockNotifications();
      server.use(
        http.put(
          "/hub/assessments/1",
          () => new HttpResponse(null, { status: 500 })
        ),
        http.get("/hub/applications/1", () =>
          HttpResponse.json({ id: 1, name: "app" })
        )
      );
      render(
        <NotificationsContext.Provider value={notifications}>
          <MemoryRouter>
            <AssessmentWizard assessment={assessment} onClose={onClose} />
          </MemoryRouter>
        </NotificationsContext.Provider>
      );
      await user.click(
        await screen.findByRole("button", { name: "actions.next" })
      );
      const comments = await screen.findByRole("textbox", { name: "comments" });
      await user.type(comments, ", changed");
      // Leaving the field validates the form, which disables the button meanwhile.
      await user.tab();
      const button = screen.getByRole("button", { name: action });
      await waitFor(() => expect(button).toBeEnabled());
      await user.click(button);

      await waitFor(() =>
        expect(notifications.pushNotification).toHaveBeenCalledWith(
          expect.objectContaining({ title: failure, variant: "danger" })
        )
      );
      expect(notifications.pushNotification).toHaveBeenCalledTimes(1);
      expect(onClose).not.toHaveBeenCalled();
      expect(comments).toHaveValue("initial note, changed");

      const saved = jest.fn();
      server.use(
        http.put("/hub/assessments/1", async ({ request }) => {
          saved(await request.json());
          return new HttpResponse(null, { status: 204 });
        })
      );
      await waitFor(() => expect(button).toBeEnabled());
      await user.dblClick(button);

      await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
      expect(saved).toHaveBeenCalledTimes(1);
      expect(saved.mock.calls[0][0].sections[0].comment).toBe(
        "initial note, changed"
      );
    }
  );
});
