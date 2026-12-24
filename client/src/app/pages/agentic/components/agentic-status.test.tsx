import userEvent from "@testing-library/user-event";

import { englishT } from "@app/test-config/english-i18n";
import { render, screen } from "@app/test-config/test-utils";

import {
  RunStatus,
  StatusPresentation,
  VerificationStatusText,
  statusPresentation,
} from "./agentic-status";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);

/** Each status as the user reads it, with its color. */
const rows = (section: Record<string, StatusPresentation>) =>
  Object.entries(section).map(([value, { labelKey, status }]) => [
    value,
    (englishT as (key: string) => string)(labelKey),
    status ?? "none",
  ]);

describe("statusPresentation", () => {
  it("run and stage: a status that waits for a person reads Action required", () => {
    expect(rows(statusPresentation.run)).toEqual([
      ["Pending", "Pending", "none"],
      ["Running", "Running", "info"],
      ["Succeeded", "Succeeded", "success"],
      ["Failed", "Failed", "danger"],
      ["AwaitingApproval", "Action required", "warning"],
      ["Canceled", "Canceled", "info"],
    ]);
  });

  it("run verification and push: only a measured pass and commits on the remote are green", () => {
    expect(rows(statusPresentation.runVerification)).toEqual([
      ["passed", "Passed", "success"],
      ["failed", "Failed", "warning"],
      ["incomplete", "Incomplete", "warning"],
      ["notRun", "Not run", "none"],
      ["notReported", "Not reported", "none"],
      ["unknown", "Unknown", "none"],
    ]);
    expect(rows(statusPresentation.runPush)).toEqual([
      ["pushed", "Pushed", "success"],
      ["noChanges", "No changes", "none"],
      ["failed", "Failed", "danger"],
      ["unknown", "Unknown", "none"],
    ]);
  });
});

describe("status components", () => {
  it("give the reason on demand, in a popover on the status", async () => {
    const reason = "No response. Check its model provider.";
    render(<VerificationStatusText status="unreachable" reason={reason} />);
    expect(screen.queryByText(reason)).toBeNull();
    await userEvent.click(screen.getByRole("button"));
    expect(await screen.findByRole("dialog")).toHaveTextContent(reason);
  });

  it("show a value outside the domain as itself instead of failing", () => {
    render(<RunStatus status={"Paused" as never} />);
    expect(screen.getByText("Paused")).toBeInTheDocument();
  });
});
