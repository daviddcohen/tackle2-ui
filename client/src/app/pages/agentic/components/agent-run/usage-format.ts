import { AgentRunUsage, RunStatus } from "@app/agentic";

const LOCALE = "en";

const compactFormat = new Intl.NumberFormat(LOCALE, {
  notation: "compact",
  maximumSignificantDigits: 3,
});

const percentFormat = new Intl.NumberFormat(LOCALE, {
  style: "percent",
  maximumFractionDigits: 0,
});

/** 121400 is "121K" and 1290000 is "1.29M". */
export const formatTokens = (tokens: number) => compactFormat.format(tokens);

export const formatTokenCounts = (
  usage: AgentRunUsage | undefined,
  t: (key: string, values: Record<string, string>) => string
): string | undefined => {
  const input = usage?.inputTokens;
  const output = usage?.outputTokens;
  if (input != null && output != null) {
    return t("agentic.stageRun.tokensInputOutput", {
      input: formatTokens(input),
      output: formatTokens(output),
    });
  }
  if (input != null) {
    return t("agentic.stageRun.tokensInput", { input: formatTokens(input) });
  }
  if (output != null) {
    return t("agentic.stageRun.tokensOutput", { output: formatTokens(output) });
  }
  return undefined;
};

export const formatPercent = (percent: number) =>
  percentFormat.format(percent / 100);

/** A cost such as "$3.42", or a plain number without a known currency. */
export const formatCost = (cost: number, currency?: string) => {
  if (currency != null && currency !== "") {
    try {
      return new Intl.NumberFormat(LOCALE, {
        style: "currency",
        currency,
      }).format(cost);
    } catch {
      // `Intl` does not know this currency code.
    }
  }
  return new Intl.NumberFormat(LOCALE, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(cost);
};

/**
 * How full the context window is, from 0 to 100. It is rounded down, so that
 * 94.9 % does not show as 95 % without its warning.
 */
export const contextPercent = (usage: AgentRunUsage | undefined) => {
  const used = usage?.contextUsed;
  const size = usage?.contextSize;
  if (used == null || size == null || size <= 0) return undefined;
  return Math.min(100, Math.max(0, Math.floor((used / size) * 100)));
};

/** At this point a compaction may no longer free enough room. */
const CONTEXT_NEARLY_FULL_PERCENT = 95;

/**
 * Only a running stage gets the warning, because nobody can act on it later.
 */
export const isContextNearlyFull = (percent: number, phase: RunStatus) =>
  phase === "Running" && percent >= CONTEXT_NEARLY_FULL_PERCENT;

/**
 * The model and the turn budget are known before the run starts, so they do not
 * count as a reading.
 */
const hasUsageReading = (usage: AgentRunUsage | undefined) =>
  usage != null &&
  [
    usage.contextUsed,
    usage.inputTokens,
    usage.outputTokens,
    usage.turnsUsed,
    usage.compactions,
    usage.cost,
  ].some((value) => value != null);

/**
 * A running stage without a reading may still get one. Without the proposed
 * `status.usage`, the Hub reports usage only when the run ends.
 */
export const hasNoUsageYet = (
  phase: RunStatus,
  usage: AgentRunUsage | undefined
) => phase === "Running" && !hasUsageReading(usage);
