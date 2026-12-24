import { render, screen } from "@app/test-config/test-utils";

import { ContextUsage } from "./context-usage";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);

const usage = { contextUsed: 121_400, contextSize: 200_000 };
const nearlyFull = { contextUsed: 194_000, contextSize: 200_000 };

const bar = () => screen.getByRole("progressbar", { name: /^Context window/ });
const isWarning = () =>
  bar().closest(".pf-v6-c-progress")?.classList.contains("pf-m-warning");

describe("ContextUsage", () => {
  it("shows the reading, and the peak once the stage stopped", () => {
    const { rerender } = render(<ContextUsage phase="Running" usage={usage} />);
    expect(screen.getByText("121K of 200K tokens (60%)")).toBeVisible();
    expect(bar()).toHaveAttribute("aria-valuenow", "60");
    rerender(
      <ContextUsage
        phase="Succeeded"
        usage={{ ...usage, peakContextUsed: 168_204 }}
      />
    );
    expect(
      screen.getByText("121K of 200K tokens (60%) · Peak 168K")
    ).toBeVisible();
  });

  it("warns from 95 % while the stage runs", () => {
    const { rerender } = render(
      <ContextUsage phase="Running" usage={nearlyFull} />
    );
    expect(isWarning()).toBe(true);
    rerender(<ContextUsage phase="Running" usage={usage} />);
    expect(isWarning()).toBe(false);
    rerender(<ContextUsage phase="Succeeded" usage={nearlyFull} />);
    expect(isWarning()).toBe(false);
  });

  it("says why there is no reading", () => {
    const { rerender } = render(<ContextUsage phase="Running" isLoading />);
    expect(screen.getByText("Loading")).toBeInTheDocument();
    // The limits are known before the agent reports what it uses.
    rerender(<ContextUsage phase="Running" usage={{ contextSize: 200_000 }} />);
    expect(screen.getByText("Not reported yet")).toBeVisible();
    rerender(<ContextUsage phase="Succeeded" usage={{ turnsUsed: 3 }} />);
    expect(screen.getByText("Not reported")).toBeVisible();
    rerender(<ContextUsage phase="Succeeded" isUnavailable />);
    expect(screen.getByText("Unavailable")).toBeVisible();
    expect(screen.queryByRole("progressbar")).toBeNull();
  });

  it("shows the percent, and the stage and tokens to screen readers", () => {
    render(
      <ContextUsage stageName="Migrate" phase="Running" usage={nearlyFull} />
    );
    expect(screen.getByText("97%")).toBeVisible();
    expect(bar()).toHaveAccessibleName("Context window of Migrate");
    expect(bar()).toHaveAttribute(
      "aria-valuetext",
      "194K of 200K tokens (97%)"
    );
    expect(isWarning()).toBe(false);
  });
});
