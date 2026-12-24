import userEvent from "@testing-library/user-event";

import { render, screen } from "@app/test-config/test-utils";

import ConfirmDeleteDialog from "../ConfirmDeleteDialog/ConfirmDeleteDialog";

describe("ConfirmDeleteDialog", () => {
  const dialog = (nameToDelete?: string) => (
    <ConfirmDeleteDialog
      isOpen={nameToDelete != null}
      nameToDelete={nameToDelete}
      deleteObjectMessage="This deletes the questionnaire."
      titleWhat="questionnaire"
      onClose={jest.fn()}
      onConfirmDelete={jest.fn()}
    />
  );

  it("is gone at once when it closes, and asks for the name again when it opens", async () => {
    const { rerender } = render(dialog("Cloud readiness"));
    const opened = screen.getByRole("dialog");
    await userEvent.type(screen.getByRole("textbox"), "Cloud readiness");
    expect(screen.getByRole("button", { name: "confirm" })).toBeEnabled();

    await userEvent.click(screen.getByRole("button", { name: "cancel" }));
    rerender(dialog());
    expect(opened).not.toBeInTheDocument();

    rerender(dialog("Cloud readiness"));
    expect(screen.getByRole("textbox")).toHaveValue("");
    expect(screen.getByRole("button", { name: "confirm" })).toBeDisabled();
  });
});
