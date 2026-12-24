import { AxiosError, AxiosHeaders } from "axios";

import { saveFieldError } from "./save-field-error";

const FIELDS = ["name", "content", "repoUrl"] as const;
const TAKEN = {
  field: "name",
  message: "A skill with this name already exists.",
} as const;

const refused = (error: string) =>
  new AxiosError("Request failed", "500", undefined, undefined, {
    status: 500,
    statusText: "",
    headers: {},
    config: { headers: new AxiosHeaders() },
    data: { error },
  });

describe("saveFieldError", () => {
  it("puts a taken name on the name field with the form's message", () => {
    expect(
      saveFieldError(
        refused('skillcards.konveyor.io "x" already exists'),
        FIELDS,
        TAKEN
      )
    ).toEqual(TAKEN);
  });

  it("puts an Invalid on the field it names, with the Hub's explanation", () => {
    expect(
      saveFieldError(
        refused(
          'SkillCard.konveyor.io "x" is invalid: spec.inline: Too long: may not be more than 65536 bytes'
        ),
        FIELDS,
        TAKEN
      )
    ).toEqual({
      field: "content",
      message: "may not be more than 65536 bytes",
    });
  });

  it("leaves every other failure to a notification", () => {
    for (const error of [
      // On a field the form does not list.
      refused(
        'SkillCard.konveyor.io "x" is invalid: spec.type: Unsupported value: "z"'
      ),
      new Error("Network Error"),
    ]) {
      expect(saveFieldError(error, FIELDS, TAKEN)).toBeUndefined();
    }
  });
});
