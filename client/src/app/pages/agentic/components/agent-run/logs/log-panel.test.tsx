import userEvent from "@testing-library/user-event";

import { render, screen } from "@app/test-config/test-utils";

import { LogPanel } from "./log-panel";
import { ShownLog } from "./use-shown-log";

const renderPanel = (line: string) => {
  const log: ShownLog = {
    lines: ["first line", line, "last line"],
    isLive: false,
    isLoading: false,
    error: null,
    isNotFound: false,
    isNotRecorded: false,
    refetch: jest.fn(),
  };
  return render(
    <LogPanel
      regionRef={{ current: null }}
      logLabel="Agent log"
      log={log}
      containerSelect={null}
      isWrapped
      onWrapChange={jest.fn()}
      onDownload={jest.fn()}
    />
  );
};

const { getComputedStyle } = window;

// The real log viewer, with the sizes that jsdom lacks (no layout, no canvas
// to measure text with).
beforeEach(() => {
  jest
    .spyOn(HTMLCanvasElement.prototype, "getContext")
    .mockReturnValue({ measureText: () => ({ width: 7 }) } as never);
  jest.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(700);
  jest.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(400);
  jest.spyOn(window, "getComputedStyle").mockImplementation((element) =>
    Object.assign(getComputedStyle(element), {
      lineHeight: "18px",
      width: "40px",
      paddingLeft: "0px",
      paddingRight: "0px",
    })
  );
  // Long lines take their own path in Chrome.
  jest.spyOn(navigator, "userAgent", "get").mockReturnValue("Chrome");
});
afterEach(() => {
  jest.restoreAllMocks();
});

describe("LogPanel keeps log lines whole", () => {
  it("when a very long line with tags wraps, at the height of all its rows", () => {
    const line = `<b>bold</b>${"a".repeat(5000)}`;
    renderPanel(line);
    // 5,011 characters in rows of 94, each 18px high.
    expect(screen.getByText(line).parentElement).toHaveStyle({
      height: `${54 * 18}px`,
    });
  });

  it("in a search for HTML, which still finds the line", async () => {
    const line = "some <b>bold</b> &lt; text";
    renderPanel(line);
    const search = screen.getByRole("textbox", { name: /search/i });
    for (const html of ["<b>", "&lt;"]) {
      await userEvent.clear(search);
      await userEvent.type(search, html);
      expect(search).toHaveValue(html);
      expect(screen.getByText("1 / 1")).toBeInTheDocument();
      expect(screen.getByText(line)).toBeInTheDocument();
    }

    await userEvent.clear(search);
    await userEvent.type(search, "bold");
    expect(screen.getByText("bold")).toHaveClass("pf-m-current");
  });

  it("in a search for text with two spaces, which is highlighted", async () => {
    renderPanel("INFO  [io.quarkus] started");
    const search = screen.getByRole("textbox", { name: /search/i });
    await userEvent.click(search);
    await userEvent.paste("INFO  [io.quarkus]");
    expect(screen.getByText("1 / 1")).toBeInTheDocument();
    expect(
      screen.getByText("INFO  [io.quarkus]", { normalizer: String })
    ).toHaveClass("pf-m-current");
  });

  it("when a line has a link, which shows as text", () => {
    renderPanel(
      "see \u001b]8;;https://example.com\u001b\\the docs\u001b]8;;\u001b\\ now"
    );
    expect(screen.getByText("see the docs now")).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("when the line before has a link that does not end", () => {
    renderPanel("see \u001b]8;;https://example.com");
    expect(screen.getByText("see 8;;https://example.com")).toBeInTheDocument();
    expect(screen.getByText("last line")).toBeInTheDocument();
  });
});
