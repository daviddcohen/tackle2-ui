import { AxiosError, AxiosHeaders } from "axios";

import {
  RenameNotSupportedError,
  agenticErrorReason,
  assertNotRenamed,
  isAgenticRequestError,
} from "@app/agentic";
import { isNotFoundError } from "@app/queries/retry";
import { getAxiosErrorMessage } from "@app/utils/utils";

import { AgenticHubError, hubCall, toAgenticError } from "./errors";

const axiosError = (status: number | undefined, data?: unknown) =>
  new AxiosError(
    "Request failed",
    status != null ? String(status) : "ERR_NETWORK",
    undefined,
    undefined,
    status != null
      ? {
          status,
          statusText: "",
          headers: {},
          config: { headers: new AxiosHeaders() },
          data,
        }
      : undefined
  );

const hubError = (status: number, error: string) =>
  axiosError(status, { error });

// Messages as the real Hub answered them (realhub/smoke-result.txt).
const SAMPLES = {
  alreadyExists: 'skillcards.konveyor.io "smoke-skill" already exists',
  invalidSpec:
    'SkillCard.konveyor.io "smoke-cel" is invalid: spec: Invalid value: exactly one of image, source, or inline must be set',
  invalidName:
    'SkillCard.konveyor.io "Smoke_Bad" is invalid: metadata.name: Invalid value: "Smoke_Bad": a lowercase RFC 1123 subdomain must consist of lower case alphanumeric characters',
  invalidImage:
    'Agent.konveyor.io "smoke-noimage" is invalid: spec.image: Invalid value: "": spec.image in body should be at least 1 chars long',
  invalidParam:
    'Agent.konveyor.io "smoke-agent2" is invalid: spec.params[0]: Invalid value: a parameter with a default value cannot be required',
  notFound: 'agents.konveyor.io "does-not-exist" not found',
  unknownField: 'json: unknown field "summary"',
  rbac: 'agents.konveyor.io is forbidden: User "system:serviceaccount:konveyor-tackle:tackle-hub" cannot list resource "agents" in API group "konveyor.io"',
  forbiddenName: 'skillcards.konveyor.io "forbidden-apis" already exists',
  forbiddenCause:
    'Agent.konveyor.io "smoke-agent" is invalid: spec.image: Forbidden: may not be set',
};

const classify = (error: unknown, fields?: Record<string, string>) =>
  toAgenticError(error, fields) as AgenticHubError;

describe("toAgenticError", () => {
  it("maps AlreadyExists (a Hub 500) to the name field", () => {
    const error = classify(hubError(500, SAMPLES.alreadyExists));
    expect(error).toBeInstanceOf(AgenticHubError);
    expect(error.agenticReason).toBe("AlreadyExists");
    expect(error.field).toBe("name");
    expect(agenticErrorReason(error)).toBe("AlreadyExists");
  });

  it("places AlreadyExists on the field the caller names for metadata.name", () => {
    const error = classify(hubError(500, SAMPLES.alreadyExists), {
      "metadata.name": "content",
    });
    expect(error.agenticReason).toBe("AlreadyExists");
    expect(error.field).toBe("content");
  });

  it("maps a CRD rule on the whole spec to Invalid with no field", () => {
    const error = classify(hubError(500, SAMPLES.invalidSpec));
    expect(error.agenticReason).toBe("Invalid");
    expect(error.field).toBeUndefined();
    expect(error.detail).toBe(
      "exactly one of image, source, or inline must be set"
    );
  });

  it("maps an invalid name to the name field and drops the echoed value", () => {
    const error = classify(hubError(500, SAMPLES.invalidName));
    expect(error.agenticReason).toBe("Invalid");
    expect(error.field).toBe("name");
    expect(error.detail).toBe(
      "a lowercase RFC 1123 subdomain must consist of lower case alphanumeric characters"
    );
  });

  it("names the request field of a spec path, ignoring indexes", () => {
    const fields = { "spec.params": "parameters", "spec.image": "image" };
    const param = classify(hubError(500, SAMPLES.invalidParam), fields);
    expect(param.field).toBe("parameters");
    expect(param.detail).toBe(
      "a parameter with a default value cannot be required"
    );
    expect(classify(hubError(500, SAMPLES.invalidImage), fields).field).toBe(
      "image"
    );
    expect(
      classify(hubError(500, SAMPLES.invalidImage), {}).field
    ).toBeUndefined();
  });

  it("maps 404 and a NotFound message to NotFound, still a 404 AxiosError", () => {
    const error = classify(hubError(404, SAMPLES.notFound));
    expect(error.agenticReason).toBe("NotFound");
    expect(isNotFoundError(error)).toBe(true);
    expect(getAxiosErrorMessage(error)).toBe(SAMPLES.notFound);
  });

  it("maps the strict decoder's 400 to BadRequest", () => {
    expect(classify(hubError(400, SAMPLES.unknownField)).agenticReason).toBe(
      "BadRequest"
    );
  });

  it("maps RBAC refusals and 403 to Forbidden, and 401 to Unauthorized", () => {
    expect(classify(hubError(500, SAMPLES.rbac)).agenticReason).toBe(
      "Forbidden"
    );
    expect(classify(axiosError(403)).agenticReason).toBe("Forbidden");
    expect(classify(axiosError(401)).agenticReason).toBe("Unauthorized");
  });

  it("does not take a message that only has the word forbidden for an RBAC refusal", () => {
    const taken = classify(hubError(500, SAMPLES.forbiddenName));
    expect(taken.agenticReason).toBe("AlreadyExists");
    expect(taken.field).toBe("name");
    const invalid = classify(hubError(500, SAMPLES.forbiddenCause), {
      "spec.image": "image",
    });
    expect(invalid.agenticReason).toBe("Invalid");
    expect(invalid.field).toBe("image");
    expect(invalid.detail).toBe("may not be set");
  });

  it("maps no answer and 502-504 to Unavailable, anything else to Unknown", () => {
    expect(classify(axiosError(undefined)).agenticReason).toBe("Unavailable");
    expect(classify(axiosError(503, { message: "down" })).agenticReason).toBe(
      "Unavailable"
    );
    expect(classify(hubError(500, "boom")).agenticReason).toBe("Unknown");
  });

  it("returns other errors as they are, and classifies once", () => {
    const plain = new Error("not a request");
    expect(toAgenticError(plain)).toBe(plain);
    const once = classify(hubError(404, SAMPLES.notFound));
    expect(toAgenticError(once)).toBe(once);
  });
});

describe("hubCall", () => {
  it("passes results through and classifies failures", async () => {
    await expect(hubCall(Promise.resolve(1))).resolves.toBe(1);
    const failure = hubCall(() =>
      Promise.reject(hubError(500, SAMPLES.alreadyExists))
    );
    await expect(failure).rejects.toBeInstanceOf(AgenticHubError);
    await expect(failure).rejects.toMatchObject({
      agenticReason: "AlreadyExists",
      field: "name",
    });
  });
});

describe("assertNotRenamed", () => {
  const current = { id: "code-migrator", name: "Code Migrator" };

  it("accepts the current name", () => {
    expect(() => assertNotRenamed(current, "Code Migrator")).not.toThrow();
    expect(() => assertNotRenamed(current, " Code Migrator ")).not.toThrow();
  });

  it("refuses another name with a typed error on the name field", () => {
    let thrown: unknown;
    try {
      assertNotRenamed(current, "Code Migrator 2");
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(RenameNotSupportedError);
    expect(isAgenticRequestError(thrown)).toBe(true);
    expect(thrown).toMatchObject({
      agenticReason: "RenameNotSupported",
      field: "name",
      id: "code-migrator",
      requestedName: "Code Migrator 2",
    });
  });
});
