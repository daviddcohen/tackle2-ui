import { formatDuration } from "@app/utils/agentic";

import { planRunDurationSeconds, stageRunDurationSeconds } from "./projection";

const start = "2026-11-10T10:06:00Z";
const now = Date.parse("2026-11-10T10:15:30Z");
const awaitingSince = "2026-11-10T10:15:00Z";

describe("stageRunDurationSeconds", () => {
  it("stops a stage awaiting approval when it began to wait", () => {
    expect(
      stageRunDurationSeconds(
        { status: "AwaitingApproval", startedAt: start, awaitingSince },
        now
      )
    ).toBe(540);
    // And stays there once it is decided.
    expect(
      stageRunDurationSeconds({
        status: "Succeeded",
        startedAt: start,
        awaitingSince,
        completedAt: "2026-11-10T12:00:00Z",
      })
    ).toBe(540);
    expect(
      stageRunDurationSeconds(
        { status: "AwaitingApproval", startedAt: start },
        now
      )
    ).toBeUndefined();
  });
});

describe("planRunDurationSeconds", () => {
  it("measures a finished run from start to completion", () => {
    expect(
      planRunDurationSeconds(
        {
          status: "Failed",
          startedAt: start,
          completedAt: "2026-11-10T10:25:00Z",
          stageRuns: [{ status: "Failed" }],
        },
        now
      )
    ).toBe(1140);
  });

  it("leaves out the time its stages waited for a decision", () => {
    // 5 minutes of work, 3 days of waiting, 10 minutes of work, 1 hour of
    // waiting: approved, then waiting, approved, rejected or canceled.
    const approved = {
      status: "Succeeded" as const,
      awaitingSince: "2026-11-10T10:11:00Z",
      approvedAt: "2026-11-13T10:11:00Z",
    };
    const second = { awaitingSince: "2026-11-13T10:21:00Z" };
    const decidedAt = "2026-11-13T11:21:00Z";
    const running = {
      status: "Running" as const,
      startedAt: start,
      stageRuns: [approved, { status: "Running" as const }],
    };
    expect(
      planRunDurationSeconds(running, Date.parse("2026-11-13T10:12:00Z"))
    ).toBe(360);
    expect(
      planRunDurationSeconds(
        {
          status: "AwaitingApproval",
          startedAt: start,
          stageRuns: [approved, { status: "AwaitingApproval", ...second }],
        },
        Date.parse(decidedAt)
      )
    ).toBe(900);
    expect(
      planRunDurationSeconds(
        {
          status: "Running",
          startedAt: start,
          stageRuns: [
            approved,
            { status: "Succeeded", ...second, approvedAt: decidedAt },
            { status: "Running" },
          ],
        },
        Date.parse("2026-11-13T11:22:00Z")
      )
    ).toBe(960);
    const endings = [
      ["Failed", "Failed"],
      ["Canceled", "Succeeded"],
    ] as const;
    endings.forEach(([status, stageStatus]) =>
      expect(
        planRunDurationSeconds({
          status,
          startedAt: start,
          completedAt: decidedAt,
          stageRuns: [
            approved,
            { status: stageStatus, ...second },
            { status: "Pending" },
          ],
        })
      ).toBe(900)
    );
  });
});

describe("formatDuration", () => {
  it("rolls minutes up into hours from one hour on", () => {
    expect(formatDuration(45)).toBe("45s");
    expect(formatDuration(9 * 60 + 5)).toBe("9m 5s");
    expect(formatDuration(3600)).toBe("1h");
    expect(formatDuration(3600 + 59)).toBe("1h");
    expect(formatDuration(2 * 3600 + 15 * 60 + 30)).toBe("2h 15m");
    expect(formatDuration(24 * 3600 - 1)).toBe("23h 59m");
  });

  it("rolls hours up into days from one day on", () => {
    expect(formatDuration(24 * 3600)).toBe("1d");
    expect(formatDuration(75 * 3600)).toBe("3d 3h");
  });
});
