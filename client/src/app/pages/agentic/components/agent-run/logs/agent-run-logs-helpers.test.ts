import { displayLogLine } from "./agent-run-logs-helpers";

describe("displayLogLine", () => {
  it.each([
    ["keeps colors", "\u001b[1;32mOK\u001b[0m", "\u001b[1;32mOK\u001b[0m"],
    ["drops cursor moves", "\u001b[2K\u001b[1Gdone", "done"],
    ["keeps a progress bar on one row", "10%\r20%\r100%", "10% 20% 100%"],
    [
      "lines up tabs, without counting colors",
      "12:00Z\t\u001b[36mINFO\u001b[0m\tdone",
      "12:00Z  \u001b[36mINFO\u001b[0m    done",
    ],
  ])("%s", (_name, line, shown) => {
    expect(displayLogLine(line)).toBe(shown);
  });
});
