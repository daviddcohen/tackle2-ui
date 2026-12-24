import { AxiosError, AxiosHeaders } from "axios";

import { readAgenticError } from "./errors";

const hubError = (status: number, error?: string) =>
  new AxiosError("Request failed", String(status), undefined, undefined, {
    status,
    statusText: "",
    headers: {},
    config: { headers: new AxiosHeaders() },
    data: { error },
  });

// The Hub's own messages: it sends Kubernetes refusals as 500.
describe("readAgenticError", () => {
  it("knows a taken name, also one with the word forbidden", () => {
    for (const name of ["smoke-skill", "forbidden-apis"]) {
      expect(
        readAgenticError(
          hubError(500, `skillcards.konveyor.io "${name}" already exists`)
        )
      ).toMatchObject({ reason: "AlreadyExists" });
    }
  });

  it.each([
    [
      "name",
      'metadata.name: Invalid value: "Smoke_Bad": a lowercase RFC 1123 subdomain must consist of lower case alphanumeric characters',
      "a lowercase RFC 1123 subdomain must consist of lower case alphanumeric characters",
    ],
    [
      "parameters",
      "spec.params[0]: Invalid value: a parameter with a default value cannot be required",
      "a parameter with a default value cannot be required",
    ],
    ["imageRef", "spec.image: Forbidden: may not be set", "may not be set"],
    // A rule of the whole object.
    [
      undefined,
      "spec: Invalid value: exactly one of image, source, or inline must be set",
      "exactly one of image, source, or inline must be set",
    ],
  ])(
    "places a refused value on %s, with the reason",
    (field, cause, detail) => {
      expect(
        readAgenticError(
          hubError(500, `Agent.konveyor.io "smoke" is invalid: ${cause}`)
        )
      ).toEqual({ reason: "Invalid", detail, field });
    }
  );

  it.each([
    ["NotFound", 404, 'agents.konveyor.io "does-not-exist" not found'],
    ["Unavailable", 503, undefined],
    ["Unknown", 500, "boom"],
  ])("reads %s from a %s", (reason, status, message) => {
    expect(readAgenticError(hubError(status, message))).toMatchObject({
      reason,
    });
  });
});
