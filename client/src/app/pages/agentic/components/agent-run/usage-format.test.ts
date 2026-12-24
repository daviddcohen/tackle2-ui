import { englishT } from "@app/test-config/english-i18n";

import {
  contextPercent,
  formatCost,
  formatTokenCounts,
  formatTokens,
} from "./usage-format";

describe("usage formats", () => {
  it("shorten token counts to three digits", () => {
    expect([999, 48_204, 121_400, 1_290_311].map(formatTokens)).toEqual([
      "999",
      "48.2K",
      "121K",
      "1.29M",
    ]);
  });

  it("show a cost in its currency, or as a plain number", () => {
    expect(formatCost(3.42, "USD")).toBe("$3.42");
    expect(formatCost(3.4)).toBe("3.40");
    expect(formatCost(3.4, "not-a-currency")).toBe("3.40");
  });

  it("round the percentage down, and stop at 100", () => {
    expect(contextPercent({ contextUsed: 159_999, contextSize: 200_000 })).toBe(
      79
    );
    expect(contextPercent({ contextUsed: 250_000, contextSize: 200_000 })).toBe(
      100
    );
  });

  it("name the token counts that a run reports", () => {
    const counts = { inputTokens: 121_400, outputTokens: 0 };
    expect(formatTokenCounts(counts, englishT)).toBe("121K input, 0 output");
    expect(formatTokenCounts({}, englishT)).toBeUndefined();
  });
});
