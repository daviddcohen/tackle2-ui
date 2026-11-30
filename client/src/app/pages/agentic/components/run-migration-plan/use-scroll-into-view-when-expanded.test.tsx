import * as React from "react";
import { fireEvent, render, screen } from "@testing-library/react";

import { useScrollIntoViewWhenExpanded } from "./use-scroll-into-view-when-expanded";

interface SectionProps {
  isLoading?: boolean;
  /** What the toggle asks for, like the preview when it only asks for a pick. */
  shouldScroll?: boolean;
}

/** An expandable section whose toggle asks for the scroll, like the Run dialog's preview. */
const Section: React.FC<SectionProps> = ({
  isLoading = false,
  shouldScroll = true,
}) => {
  const [isExpanded, setExpanded] = React.useState(false);
  const { ref, requestScroll } = useScrollIntoViewWhenExpanded<HTMLDivElement>(
    isExpanded,
    isLoading
  );
  return (
    <div ref={ref}>
      <button
        onClick={() => {
          requestScroll(!isExpanded && shouldScroll);
          setExpanded(!isExpanded);
        }}
      >
        Toggle
      </button>
    </div>
  );
};

describe("useScrollIntoViewWhenExpanded", () => {
  const { scrollIntoView: original } = Element.prototype;
  const scrollIntoView = jest.fn();

  beforeEach(() => {
    scrollIntoView.mockClear();
    Element.prototype.scrollIntoView = scrollIntoView;
  });
  afterEach(() => {
    Element.prototype.scrollIntoView = original;
  });

  const toggle = () =>
    fireEvent.click(screen.getByRole("button", { name: "Toggle" }));

  it("scrolls the section to the top once it is expanded", () => {
    const { rerender } = render(<Section />);
    expect(scrollIntoView).not.toHaveBeenCalled();

    toggle();
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(scrollIntoView).toHaveBeenCalledWith({
      block: "start",
      behavior: "smooth",
    });

    // Once: later renders do not scroll again, and collapsing does not.
    rerender(<Section isLoading />);
    rerender(<Section />);
    toggle();
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it("does not scroll when the toggle asks for none", () => {
    render(<Section shouldScroll={false} />);
    toggle();
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it("scrolls again when the content finishes loading", () => {
    const { rerender } = render(<Section isLoading />);
    toggle();
    expect(scrollIntoView).toHaveBeenCalledTimes(1);

    rerender(<Section />);
    expect(scrollIntoView).toHaveBeenCalledTimes(2);
  });

  it.each(["wheel", "keyDown", "pointerDown", "touchStart"] as const)(
    "does not scroll again once the user has moved on (%s)",
    (event) => {
      const { rerender } = render(<Section isLoading />);
      toggle();
      expect(scrollIntoView).toHaveBeenCalledTimes(1);

      fireEvent[event](document.body);
      rerender(<Section />);
      expect(scrollIntoView).toHaveBeenCalledTimes(1);
    }
  );

  it("jumps instead of gliding when the user prefers reduced motion", () => {
    const { matchMedia } = window;
    window.matchMedia = jest.fn().mockReturnValue({ matches: true });
    try {
      render(<Section />);
      toggle();
      expect(scrollIntoView).toHaveBeenCalledWith({
        block: "start",
        behavior: "auto",
      });
    } finally {
      window.matchMedia = matchMedia;
    }
  });
});
