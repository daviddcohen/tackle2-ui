import { render, screen } from "@app/test-config/test-utils";

import { DurationValue } from "./duration-value";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);

describe("DurationValue", () => {
  it("shows the time taken", () => {
    render(<DurationValue seconds={540} phase="Succeeded" />);
    expect(screen.getByText("9m")).toBeInTheDocument();
  });

  it.each([
    ["Pending", "Not started"],
    ["Running", "Not finished"],
    ["AwaitingApproval", "Not finished"],
    ["Succeeded", "Unavailable"],
    ["Failed", "Unavailable"],
  ] as const)("says why a %s duration cannot be read", (phase, text) => {
    render(<DurationValue seconds={undefined} phase={phase} />);
    expect(screen.getByText(text)).toBeInTheDocument();
  });
});
