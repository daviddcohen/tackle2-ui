import { withCapabilities } from "@app/test-config/capabilities";
import { renderHook } from "@app/test-config/test-utils";

import { useIdentityKind } from "./useIdentityKind";

jest.mock("@app/Constants", () => ({
  ...jest.requireActual("@app/Constants"),
  isAgenticEnabled: true,
}));

const offeredKinds = () =>
  renderHook(() => useIdentityKind()).result.current.kindFilterOptions.map(
    ({ value }) => value
  );

describe("useIdentityKind", () => {
  it("offers the kinds of the model providers only where providers are served", () => {
    const served = ["source", "maven", "proxy", "basic-auth", "bearer"];
    expect(offeredKinds()).toEqual([
      ...served,
      "gcp-service-account",
      "aws-access-key",
    ]);
    withCapabilities({ providers: false });
    expect(offeredKinds()).toEqual(served);
  });
});
