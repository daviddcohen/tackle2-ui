import * as fs from "node:fs";
import * as path from "node:path";

import * as React from "react";
import { act, render, screen } from "@testing-library/react";
import { t_global_spacer_2xl } from "@patternfly/react-tokens";

import { installFakeResizeObserver } from "@app/test-config/fake-resize-observer";

import {
  FILLS_FULL_HEIGHT_VIEW,
  FULL_HEIGHT_FLOOR_CLASS,
  FullHeightView,
  useLogViewerHeight,
} from "./full-height-view";
import { LOG_VIEWER_BODY_CLASS } from "./logs/log-viewer-dom";

/** The browser's default rem. */
const REM_PX = 16;

/** The `min-height` that full-height-view.css gives what fills a view, in px. */
const floorPx = () => {
  const css = fs.readFileSync(
    path.join(__dirname, "full-height-view.css"),
    "utf8"
  );
  const rule = new RegExp(
    `\\.${FULL_HEIGHT_FLOOR_CLASS}\\s*\\{[^}]*min-height:\\s*calc\\((\\d+) \\* var\\(([^)]+)\\)\\)`
  ).exec(css);
  if (rule == null) return undefined;
  const [, times, token] = rule;
  // The floor is a multiple of the 2xl spacer, in rem.
  expect(token).toBe(t_global_spacer_2xl.name);
  return Number(times) * parseFloat(t_global_spacer_2xl.value) * REM_PX;
};

/** A log region whose log viewer body shows while `isShown`. */
const LogRegion: React.FC<{ isShown: boolean }> = ({ isShown }) => {
  const regionRef = React.useRef<HTMLDivElement>(null);
  const height = useLogViewerHeight(regionRef, isShown);
  return (
    <div ref={regionRef}>
      {isShown && <div className={LOG_VIEWER_BODY_CLASS} data-testid="body" />}
      <p data-testid="height">{height ?? "none"}</p>
    </div>
  );
};

describe("FullHeightView", () => {
  let resizeObserver: ReturnType<typeof installFakeResizeObserver>;
  beforeEach(() => {
    resizeObserver = installFakeResizeObserver();
  });
  afterEach(() => resizeObserver.restore());
  /** The observers still watching something. */
  const watching = () =>
    resizeObserver.observers.filter((observer) => observer.observed.length > 0);

  it("gives what fills it a floor of 480 px", () => {
    render(
      <FullHeightView>
        <p className={FILLS_FULL_HEIGHT_VIEW}>Transcript</p>
      </FullHeightView>
    );
    expect(screen.getByText("Transcript")).toHaveClass(FULL_HEIGHT_FLOOR_CLASS);
    expect(floorPx()).toBe(480);
  });

  it("measures nothing for a view without a log viewer", () => {
    render(
      <FullHeightView>
        <p>Transcript</p>
      </FullHeightView>
    );
    expect(resizeObserver.observers).toEqual([]);
  });

  it("observes only the log viewer's body, once it shows", () => {
    const { rerender } = render(
      <FullHeightView>
        <LogRegion isShown={false} />
      </FullHeightView>
    );
    expect(resizeObserver.observers).toEqual([]);
    rerender(
      <FullHeightView>
        <LogRegion isShown />
      </FullHeightView>
    );
    expect(watching()).toHaveLength(1);
    expect(watching()[0].observed).toEqual([screen.getByTestId("body")]);
  });

  it("observes a log viewer that shows as its parent's region mounts", () => {
    // The region belongs to a parent, as in the logs view, and the log shows
    // in the first render (a log already loaded). StrictMode would run the
    // effect a second time, after the parent's ref is attached: the app does
    // not use it.
    const Panel: React.FC<{
      regionRef: React.RefObject<HTMLDivElement>;
    }> = ({ regionRef }) => {
      useLogViewerHeight(regionRef, true);
      return <div className={LOG_VIEWER_BODY_CLASS} data-testid="body" />;
    };
    const Region = () => {
      const regionRef = React.useRef<HTMLDivElement>(null);
      return (
        <div ref={regionRef}>
          <Panel regionRef={regionRef} />
        </div>
      );
    };
    render(<Region />, { reactStrictMode: false });
    expect(watching()).toHaveLength(1);
    expect(watching()[0].observed).toEqual([screen.getByTestId("body")]);
  });

  it("gives the log viewer its body's new height", () => {
    render(<LogRegion isShown />);
    const body = screen.getByTestId("body");
    expect(screen.getByTestId("height")).toHaveTextContent("none");
    for (const height of [538, 467]) {
      Object.defineProperty(body, "clientHeight", {
        configurable: true,
        value: height,
      });
      act(() => resizeObserver.resize(body));
      expect(screen.getByTestId("height")).toHaveTextContent(`${height}`);
    }
  });

  it("stops observing when the log viewer goes and on unmount", () => {
    const { rerender, unmount } = render(<LogRegion isShown />);
    expect(watching()).toHaveLength(1);
    rerender(<LogRegion isShown={false} />);
    expect(watching()).toEqual([]);
    rerender(<LogRegion isShown />);
    expect(watching()).toHaveLength(1);
    unmount();
    expect(watching()).toEqual([]);
    expect(
      resizeObserver.observers.every((observer) => observer.isDisconnected)
    ).toBe(true);
  });
});
