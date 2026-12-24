import { render, screen } from "@app/test-config/test-utils";

import { RunStatusLine } from "./run-page-layout";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);
jest.mock("react-router", () => jest.requireActual("react-router"));

describe("RunStatusLine", () => {
  it("announces a new status, not the sentence beside it", () => {
    const { rerender } = render(
      <RunStatusLine status="Running">Started today</RunStatusLine>
    );
    const live = screen.getByText("Running").closest("[aria-live]");
    expect(live).toHaveAttribute("aria-live", "polite");
    expect(live).toHaveAttribute("aria-atomic", "true");
    expect(live).not.toHaveTextContent("Started today");
    rerender(
      <RunStatusLine status="AwaitingApproval">Started today</RunStatusLine>
    );
    // The same region, with the new status in it.
    expect(live).toHaveTextContent("Action required");
  });
});
