import { TranscriptDiff } from "@app/agentic";

/** Unchanged lines around a change, as in `diff -u`. */
const CONTEXT_LINES = 3;

/**
 * A larger change is shown as one block, because comparing its lines takes too
 * long.
 */
const MAX_LCS_CELLS = 1_000_000;

export type DiffLine =
  { kind: "context" | "removed" | "added"; text: string } | { kind: "skipped" };

/** A newline at the end does not start another line. */
export const splitLines = (text: string | undefined) => {
  if (text == null || text === "") return [];
  const lines = text.split("\n");
  if (lines[lines.length - 1] === "") lines.pop();
  return lines;
};

/**
 * Compares by longest common subsequence, so that edits in two places show as
 * two changes.
 */
const compare = (before: string[], after: string[]): DiffLine[] => {
  let start = 0;
  while (
    start < before.length &&
    start < after.length &&
    before[start] === after[start]
  ) {
    start++;
  }
  let end = 0;
  while (
    end < before.length - start &&
    end < after.length - start &&
    before[before.length - 1 - end] === after[after.length - 1 - end]
  ) {
    end++;
  }
  const old = before.slice(start, before.length - end);
  const next = after.slice(start, after.length - end);
  const middle: DiffLine[] = [];
  if (old.length * next.length > MAX_LCS_CELLS) {
    old.forEach((text) => middle.push({ kind: "removed", text }));
    next.forEach((text) => middle.push({ kind: "added", text }));
  } else {
    // lengths[i][j] is the number of common lines of old[i..] and next[j..].
    const lengths = Array.from({ length: old.length + 1 }, () =>
      new Array<number>(next.length + 1).fill(0)
    );
    for (let i = old.length - 1; i >= 0; i--) {
      for (let j = next.length - 1; j >= 0; j--) {
        lengths[i][j] =
          old[i] === next[j]
            ? lengths[i + 1][j + 1] + 1
            : Math.max(lengths[i + 1][j], lengths[i][j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < old.length || j < next.length) {
      if (i < old.length && j < next.length && old[i] === next[j]) {
        middle.push({ kind: "context", text: old[i] });
        i++;
        j++;
      } else if (
        j >= next.length ||
        (i < old.length && lengths[i + 1][j] >= lengths[i][j + 1])
      ) {
        middle.push({ kind: "removed", text: old[i] });
        i++;
      } else {
        middle.push({ kind: "added", text: next[j] });
        j++;
      }
    }
  }
  return [
    ...before
      .slice(0, start)
      .map((text) => ({ kind: "context" as const, text })),
    ...middle,
    ...before
      .slice(before.length - end)
      .map((text) => ({ kind: "context" as const, text })),
  ];
};

/**
 * A file change as lines, with a few unchanged lines around each change. There
 * are no line numbers, because an agent sends only the part of the file that it
 * edits.
 */
export const diffLines = ({ oldText, newText }: TranscriptDiff): DiffLine[] => {
  const lines = compare(splitLines(oldText), splitLines(newText));
  const changed = lines.map((line) => line.kind !== "context");
  const lastChange = changed.lastIndexOf(true);
  const isNearChange = (index: number) =>
    changed
      .slice(Math.max(0, index - CONTEXT_LINES), index + CONTEXT_LINES + 1)
      .some(Boolean);
  const shown: DiffLine[] = [];
  lines.forEach((line, index) => {
    if (line.kind !== "context" || isNearChange(index)) {
      shown.push(line);
    } else if (
      shown.length > 0 &&
      shown[shown.length - 1].kind !== "skipped" &&
      index < lastChange
    ) {
      shown.push({ kind: "skipped" });
    }
  });
  return shown;
};

export const diffLineText = (line: DiffLine) =>
  line.kind === "skipped"
    ? "..."
    : `${line.kind === "removed" ? "-" : line.kind === "added" ? "+" : " "}${line.text}`;
