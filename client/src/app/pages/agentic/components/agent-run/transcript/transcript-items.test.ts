import { TranscriptEntry } from "@app/agentic";

import {
  ToolCallEntry,
  entryKey,
  entryTime,
  groupTranscript,
  hasOutput,
  isExpandedByDefault,
  itemTime,
  repeatNumbers,
  shownToolKind,
  stageMessageEntries,
  stepPresentation,
  thoughtSummary,
} from "./transcript-items";

const at = (time: string) => `2026-11-16T${time}Z`;

const message = (
  id: string,
  role: "agent" | "user" = "agent"
): TranscriptEntry => ({
  kind: "message",
  id,
  at: at("10:00:00"),
  role,
  text: `message ${id}`,
});

const thought = (id: string): TranscriptEntry => ({
  kind: "thought",
  id,
  at: at("10:00:01"),
  text: "thinking",
});

const call = (
  id: string,
  overrides: Partial<ToolCallEntry> = {}
): ToolCallEntry => ({
  kind: "toolCall",
  id,
  at: at("10:00:02"),
  toolCallId: `toolu_${id}`,
  title: `call ${id}`,
  status: "completed",
  ...overrides,
});

const gap: TranscriptEntry = {
  kind: "gap",
  id: "gap",
  from: at("10:05:00"),
  to: at("10:06:00"),
};

const ids = (entries: readonly TranscriptEntry[]) =>
  entries.map((entry) => entry.id);

describe("groupTranscript", () => {
  it("starts a turn where the agent speaks, with the thoughts just before it", () => {
    const items = groupTranscript([
      thought("1"),
      message("2"),
      call("3"),
      thought("4"),
      message("5"),
    ]);
    expect(
      items.map((item) => (item.kind === "turn" ? ids(item.entries) : []))
    ).toEqual([["1", "2", "3", "4"], ["5"]]);
  });

  it("gives a user's message a turn of its own", () => {
    const items = groupTranscript([
      message("1"),
      message("2", "user"),
      call("3"),
    ]);
    expect(
      items.map((item) =>
        item.kind === "turn" ? [item.isUser, ids(item.entries)] : []
      )
    ).toEqual([
      [false, ["1"]],
      [true, ["2"]],
      [false, ["3"]],
    ]);
  });

  it("divides turns at notices and recording gaps", () => {
    const items = groupTranscript([call("1"), gap, call("2")]);
    expect(items.map((item) => item.kind)).toEqual(["turn", "divider", "turn"]);
  });

  it("keeps a turn's first entry's key as entries join it", () => {
    const before = groupTranscript([message("1")]);
    const after = groupTranscript([message("1"), call("2")]);
    expect(after[0].key).toBe(before[0].key);
  });
});

describe("entryKey and entryTime", () => {
  it("keys a tool call by its id and anything else by the entry id", () => {
    expect(entryKey(call("1"))).toBe("tool-toolu_1");
    expect(entryKey(call("1", { toolCallId: "" }))).toBe("entry-1");
    expect(entryKey(message("2"))).toBe("entry-2");
  });

  it("times a gap from its start", () => {
    expect(entryTime(gap)).toBe(at("10:05:00"));
    expect(entryTime(message("1"))).toBe(at("10:00:00"));
    expect(itemTime(groupTranscript([gap])[0])).toBe(at("10:05:00"));
  });
});

describe("isExpandedByDefault", () => {
  it("opens a failed call, and a running call only while the stage runs", () => {
    expect(isExpandedByDefault(call("1", { status: "failed" }), false)).toBe(
      true
    );
    expect(isExpandedByDefault(call("1", { status: "inProgress" }), true)).toBe(
      true
    );
    expect(
      isExpandedByDefault(call("1", { status: "inProgress" }), false)
    ).toBe(false);
    expect(isExpandedByDefault(call("1"), true)).toBe(false);
    expect(isExpandedByDefault(thought("1"), true)).toBe(false);
  });
});

describe("stepPresentation", () => {
  it("says a step that will not move on is not finished or not started", () => {
    expect(stepPresentation("inProgress", true).label).toBe("inProgress");
    expect(stepPresentation("inProgress", false).label).toBe("notFinished");
    expect(stepPresentation("pending", true).label).toBe("pending");
    expect(stepPresentation("pending", false).label).toBe("notStarted");
    expect(stepPresentation("failed", false)).toMatchObject({
      label: "failed",
      status: "danger",
      color: "red",
    });
  });
});

describe("shownToolKind", () => {
  it("shows a known kind the title does not already say", () => {
    expect(
      shownToolKind(
        call("1", { toolKind: "edit", title: "text_editor · src/Main.java" })
      )
    ).toBe("edit");
    expect(
      shownToolKind(call("1", { toolKind: "search", title: "Search the code" }))
    ).toBeUndefined();
    expect(
      shownToolKind(call("1", { toolKind: "think", title: "Plan" }))
    ).toBeUndefined();
    expect(shownToolKind(call("1"))).toBeUndefined();
  });
});

describe("thoughtSummary", () => {
  it("is the first line without its heading, quote or emphasis marks", () => {
    expect(thoughtSummary("## **Check** the EJBs\nThen the rest.")).toBe(
      "Check the EJBs"
    );
    expect(thoughtSummary("> _quoted_ idea")).toBe("quoted idea");
  });
});

describe("hasOutput", () => {
  it("is true for output text or file changes", () => {
    expect(hasOutput(call("1"))).toBe(false);
    expect(hasOutput(call("1", { output: "" }))).toBe(false);
    expect(hasOutput(call("1", { output: "done" }))).toBe(true);
    expect(
      hasOutput(
        call("1", { diffs: [{ path: "a", oldText: "", newText: "b" }] })
      )
    ).toBe(true);
  });
});

describe("repeatNumbers", () => {
  it("numbers the calls that repeat an earlier call's title", () => {
    const numbers = repeatNumbers([
      call("1", { title: "Read pom.xml" }),
      call("2", { title: "Build" }),
      message("3"),
      call("4", { title: "Read pom.xml" }),
      call("5", { title: "Read pom.xml" }),
    ]);
    expect(Array.from(numbers)).toEqual([
      ["tool-toolu_4", 2],
      ["tool-toolu_5", 3],
    ]);
  });
});

describe("stageMessageEntries", () => {
  it("makes the live session's messages transcript messages", () => {
    expect(
      stageMessageEntries([
        { role: "agent", content: "Hello", timestamp: at("10:00:00") },
      ])
    ).toEqual([
      {
        kind: "message",
        id: "stage-message-0",
        at: at("10:00:00"),
        role: "agent",
        text: "Hello",
      },
    ]);
  });
});
