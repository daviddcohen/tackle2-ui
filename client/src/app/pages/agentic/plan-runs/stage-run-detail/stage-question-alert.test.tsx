import userEvent from "@testing-library/user-event";

import { ElicitationProperty } from "@app/api/agentic/acp";
import { render, screen } from "@app/test-config/test-utils";

import { StageQuestionAlert } from "./stage-question-alert";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);

const MESSAGE = "Which Quarkus version do you target?";

const renderQuestion = (
  properties: Record<string, ElicitationProperty>,
  { required = ["answer"], message = MESSAGE } = {}
) => {
  const onAnswer = jest.fn();
  render(
    <StageQuestionAlert
      question={{
        id: "kask-1",
        message,
        requestedSchema: { properties, required },
      }}
      drafts={new Map()}
      onAnswer={onAnswer}
    />
  );
  return onAnswer;
};

const answerButton = () => screen.getByRole("button", { name: "Answer" });

describe("StageQuestionAlert", () => {
  it("takes an answer in the user's words, which cannot be blank", async () => {
    // The harness describes its one field with the question itself.
    const onAnswer = renderQuestion({
      answer: { type: "string", title: "Answer", description: MESSAGE },
    });
    expect(screen.getAllByText(MESSAGE)).toHaveLength(1);
    const field = screen.getByRole("textbox", { name: "Answer" });
    expect(field).toBeRequired();
    expect(answerButton()).toBeDisabled();
    await userEvent.type(field, "  ");
    expect(answerButton()).toBeDisabled();
    await userEvent.type(field, "3.15");
    await userEvent.click(answerButton());
    expect(onAnswer.mock.calls).toEqual([
      ["kask-1", { action: "accept", content: { answer: "  3.15" } }],
    ]);
  });

  it("offers the options that the agent gives", async () => {
    const onAnswer = renderQuestion({
      answer: { type: "string", title: "Answer", enum: ["3.15", "3.20"] },
    });
    expect(answerButton()).toBeDisabled();
    await userEvent.click(screen.getByRole("radio", { name: "3.20" }));
    await userEvent.click(answerButton());
    expect(onAnswer).toHaveBeenCalledWith("kask-1", {
      action: "accept",
      content: { answer: "3.20" },
    });
  });

  it("leaves out an optional field that is empty", async () => {
    const onAnswer = renderQuestion(
      {
        port: { type: "integer", title: "HTTP port" },
        // A field with no title goes by its name.
        notes: { type: "string" },
      },
      { required: ["port"] }
    );
    const notes = screen.getByRole("textbox", { name: "notes" });
    await userEvent.type(notes, "ok");
    await userEvent.clear(notes);
    expect(answerButton()).toBeDisabled();
    await userEvent.type(
      screen.getByRole("textbox", { name: "HTTP port" }),
      "8080"
    );
    await userEvent.click(answerButton());
    expect(onAnswer).toHaveBeenCalledWith("kask-1", {
      action: "accept",
      content: { port: "8080" },
    });
  });

  it("loads no image, and gives a link no opener: an address could carry out what the agent read", async () => {
    renderQuestion(
      { answer: { type: "string" } },
      {
        message:
          "Which? ![a](https://example.com/a.png) [docs](https://example.com)",
      }
    );
    expect(await screen.findByRole("link", { name: "docs" })).toHaveAttribute(
      "rel",
      "noopener noreferrer"
    );
    expect(screen.queryByRole("img")).toBeNull();
  });
});
