import { stripAnsi } from "./strip-ansi";

describe("stripAnsi", () => {
  it("drops colors, cursor moves, titles, links and character sets, and keeps the text", () => {
    expect(
      stripAnsi("[\u001b[1;36mINFO\u001b[m] \u001b[2K\u001b(0red\u001b(B (B)")
    ).toBe("[INFO] red (B)");
    expect(
      stripAnsi(
        "\u001b]0;title\u0007see \u001b]8;;https://example.com\u001b\\link\u001b]8;;\u001b\\"
      )
    ).toBe("see link");
  });
});
