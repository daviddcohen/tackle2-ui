import { act, renderHook } from "@testing-library/react";
import logViewerStyles from "@patternfly/react-log-viewer/dist/esm/LogViewer/css/log-viewer";

import { LogScrollEvent } from "./agent-run-logs-helpers";
import { LogFollowOptions, useLogFollow } from "./use-log-follow";

/** A log region with a rendered log viewer list, rows 1 to `rows`. */
const region = (rows: number) => {
  const root = document.createElement("div");
  root.innerHTML = `
    <div class="${logViewerStyles.logViewerScrollContainer}">
      ${Array.from(
        { length: rows },
        (_, index) =>
          `<div class="${logViewerStyles.logViewerListItem}"><span class="${logViewerStyles.logViewerIndex}">${index + 1}</span></div>`
      ).join("")}
    </div>`;
  return root;
};

const scroll = (overrides: Partial<LogScrollEvent> = {}): LogScrollEvent => ({
  scrollDirection: "forward",
  scrollOffset: 0,
  scrollOffsetToBottom: 0,
  scrollUpdateWasRequested: false,
  ...overrides,
});

/** A new list: what LogViewer reports when it rebuilds. */
const newList = scroll({ scrollOffsetToBottom: -1 });
/** The reader scrolled up, away from the end. */
const userScrollUp = scroll({
  scrollDirection: "backward",
  scrollOffsetToBottom: 400,
});

const renderFollow = (
  options: Partial<LogFollowOptions> = {},
  root: HTMLElement = region(0)
) => {
  const scrollToItem = jest.fn();
  const regionRef = { current: root };
  const hook = renderHook(
    (props: Partial<LogFollowOptions>) => {
      const follow = useLogFollow({
        lineCount: 10,
        regionRef,
        logLabel: "Agent log",
        ...options,
        ...props,
      });
      // The list LogViewer would forward its ref to.
      follow.listRef.current = { scrollToItem };
      return follow;
    },
    { initialProps: {} }
  );
  return { ...hook, scrollToItem, root };
};

describe("useLogFollow", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it("follows the last line, and pauses when the reader scrolls up", () => {
    const { result } = renderFollow();
    expect(result.current.isFollowing).toBe(true);
    expect(result.current.scrollToRow).toBe(9);

    // A programmatic scroll or a scroll down leaves following on.
    act(() =>
      result.current.onScroll(
        scroll({ scrollDirection: "backward", scrollUpdateWasRequested: true })
      )
    );
    expect(result.current.isFollowing).toBe(true);

    act(() => result.current.onScroll(userScrollUp));
    expect(result.current.isFollowing).toBe(false);
    expect(result.current.scrollToRow).toBeUndefined();

    act(() => result.current.setIsFollowing(true));
    expect(result.current.scrollToRow).toBe(9);
  });

  it("goes back to the end of a new list once it has rendered, with a focusable scroller", () => {
    const root = region(3);
    const { result, scrollToItem } = renderFollow({}, root);
    act(() => result.current.onScroll(newList));
    expect(scrollToItem).not.toHaveBeenCalled();

    act(() => jest.runOnlyPendingTimers());
    expect(scrollToItem).toHaveBeenCalledWith(9, "end");
    const scroller = root.querySelector(
      `.${logViewerStyles.logViewerScrollContainer}`
    );
    expect(scroller).toHaveAttribute("tabindex", "0");
    expect(scroller).toHaveAttribute("aria-label", "Agent log");
  });

  it("puts a paused reader back at the row they read before the rebuild", () => {
    const root = region(3);
    const { result, scrollToItem } = renderFollow({}, root);
    act(() => result.current.onScroll(userScrollUp));
    // jsdom lays nothing out: every row ends at 0, below the view's top
    // only when the top is above it.
    const scroller = root.querySelector(
      `.${logViewerStyles.logViewerScrollContainer}`
    ) as HTMLElement;
    jest
      .spyOn(scroller, "getBoundingClientRect")
      .mockReturnValue({ top: -1 } as DOMRect);

    act(() => result.current.keepPlace());
    act(() => result.current.onScroll(newList));
    act(() => jest.runOnlyPendingTimers());
    expect(scrollToItem).toHaveBeenCalledWith(0, "start");

    // A search match wins over the top row, and the place is used once.
    scrollToItem.mockClear();
    act(() => result.current.keepPlace(2));
    act(() => result.current.onScroll(newList));
    act(() => jest.runOnlyPendingTimers());
    expect(scrollToItem).toHaveBeenCalledWith(2, "center");

    scrollToItem.mockClear();
    act(() => result.current.onScroll(newList));
    act(() => jest.runOnlyPendingTimers());
    expect(scrollToItem).not.toHaveBeenCalled();
  });

  it("runs only the latest rebuild's work", () => {
    const { result, scrollToItem } = renderFollow();
    act(() => {
      result.current.onScroll(newList);
      result.current.onScroll(newList);
    });
    act(() => jest.runOnlyPendingTimers());
    expect(scrollToItem).toHaveBeenCalledTimes(1);
  });

  it("goes back to the end after a new height while following, not while paused", () => {
    const { result, rerender, scrollToItem } = renderFollow({ logHeight: 400 });
    act(() => jest.runOnlyPendingTimers());
    expect(scrollToItem).toHaveBeenCalledWith(9, "end");

    scrollToItem.mockClear();
    rerender({ logHeight: 500, lineCount: 12 });
    act(() => jest.runOnlyPendingTimers());
    expect(scrollToItem).toHaveBeenCalledWith(11, "end");

    scrollToItem.mockClear();
    act(() => result.current.onScroll(userScrollUp));
    rerender({ logHeight: 600, lineCount: 12 });
    act(() => jest.runOnlyPendingTimers());
    expect(scrollToItem).not.toHaveBeenCalled();
  });

  it("cancels its timers when it unmounts", () => {
    const { result, unmount, scrollToItem } = renderFollow({ logHeight: 400 });
    act(() => result.current.onScroll(newList));
    unmount();
    act(() => jest.runOnlyPendingTimers());
    expect(scrollToItem).not.toHaveBeenCalled();
    expect(jest.getTimerCount()).toBe(0);
  });
});
