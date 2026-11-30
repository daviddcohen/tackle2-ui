import { AgenticRequestError } from "@app/agentic/errors";

import { saveFieldError } from "./save-field-error";

const FIELDS = ["name", "content", "repoUrl"] as const;
const NAME_TAKEN = "A skill with this name already exists.";
const CONTENT_TAKEN = "A skill with this frontmatter name already exists.";
const TAKEN = { name: NAME_TAKEN, content: CONTENT_TAKEN };

/** A failure as the agentic REST layer classifies it. */
const classified = (failure: AgenticRequestError) =>
  Object.assign(new Error("Request failed with status code 500"), failure);

describe("saveFieldError", () => {
  it("puts a taken name on the name field with the form's message", () => {
    expect(
      saveFieldError(
        classified({
          agenticReason: "AlreadyExists",
          field: "name",
          detail: 'skillcards.agentic.konveyor.io "x" already exists',
        }),
        FIELDS,
        TAKEN
      )
    ).toEqual({ field: "name", message: NAME_TAKEN });
  });

  it("puts an Invalid on the field it names, with the Hub's explanation", () => {
    expect(
      saveFieldError(
        classified({
          agenticReason: "Invalid",
          field: "content",
          detail: "may not be more than 65536 bytes",
        }),
        FIELDS,
        TAKEN
      )
    ).toEqual({
      field: "content",
      message: "may not be more than 65536 bytes",
    });
  });

  it("leaves an Invalid on a field the form does not list, or on none, to a notification", () => {
    for (const field of ["loadPolicy", undefined]) {
      expect(
        saveFieldError(
          classified({
            agenticReason: "Invalid",
            field,
            detail: "Unsupported value",
          }),
          FIELDS,
          TAKEN
        )
      ).toBeUndefined();
    }
  });

  it("puts a taken name on the field it came from, with that field's message", () => {
    expect(
      saveFieldError(
        classified({
          agenticReason: "AlreadyExists",
          field: "content",
          detail: 'skillcards.agentic.konveyor.io "x" already exists',
        }),
        FIELDS,
        TAKEN
      )
    ).toEqual({ field: "content", message: CONTENT_TAKEN });
  });

  it("puts a taken name the Hub does not place on the name field", () => {
    expect(
      saveFieldError(
        classified({
          agenticReason: "AlreadyExists",
          detail: 'skillcards.agentic.konveyor.io "x" already exists',
        }),
        FIELDS,
        TAKEN
      )
    ).toEqual({ field: "name", message: NAME_TAKEN });
  });

  it("leaves a taken name to a notification when the form has no message for its field", () => {
    expect(
      saveFieldError(
        classified({
          agenticReason: "AlreadyExists",
          field: "content",
          detail: 'skillcards.agentic.konveyor.io "x" already exists',
        }),
        FIELDS,
        { name: NAME_TAKEN }
      )
    ).toBeUndefined();
  });

  it("leaves a taken name to a notification when the form has no name field", () => {
    expect(
      saveFieldError(
        classified({
          agenticReason: "AlreadyExists",
          field: "name",
          detail: 'skillcards.agentic.konveyor.io "x" already exists',
        }),
        ["content"],
        TAKEN
      )
    ).toBeUndefined();
  });

  it("puts an Invalid on the form field that edits the request field it names", () => {
    expect(
      saveFieldError(
        classified({
          agenticReason: "Invalid",
          field: "provider",
          detail: "Unsupported value",
        }),
        ["name", "providerId"],
        {},
        { provider: "providerId" }
      )
    ).toEqual({ field: "providerId", message: "Unsupported value" });
  });

  it("leaves every other failure to a notification", () => {
    for (const error of [
      classified({
        agenticReason: "RenameNotSupported",
        field: "name",
        detail: "The name cannot be changed.",
      }),
      classified({
        agenticReason: "Unavailable",
        detail: "Service Unavailable",
      }),
      new Error("Network Error"),
      undefined,
    ]) {
      expect(saveFieldError(error, FIELDS, TAKEN)).toBeUndefined();
    }
  });
});
