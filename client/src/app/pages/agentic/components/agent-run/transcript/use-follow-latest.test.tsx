import { act, fireEvent, render, screen } from "@testing-library/react";

import { useFollowLatest } from "./use-follow-latest";

const LINE_PX = 20;
const BOX_PX = 200;

const Box = ({ lines }: { lines: number }) => {
  const { ref, resumeFollowing } = useFollowLatest(true);
  return (
    <>
      <div ref={ref} data-testid="box">
        {Array.from({ length: lines }, (_, i) => (
          <p key={i}>line {i}</p>
        ))}
      </div>
      <button onClick={resumeFollowing}>Back to latest</button>
    </>
  );
};

/** A box of 20 lines, with the sizes that jsdom does not compute. */
const renderBox = async () => {
  const { rerender } = render(<Box lines={0} />);
  const box = screen.getByTestId("box");
  Object.defineProperties(box, {
    clientHeight: { value: BOX_PX },
    scrollHeight: { get: () => box.childElementCount * LINE_PX },
  });
  /** Waits for the hook's mutation observer to see the new lines. */
  const showLines = (lines: number) =>
    act(async () => rerender(<Box lines={lines} />));
  await showLines(20);
  return { box, showLines };
};

const scrollTo = (box: HTMLElement, top: number) => {
  box.scrollTop = top;
  fireEvent.scroll(box);
};

describe("useFollowLatest", () => {
  it("keeps the latest entry in view", async () => {
    const { box, showLines } = await renderBox();
    await showLines(30);
    expect(box.scrollTop).toBe(30 * LINE_PX);
  });

  it("lets go when the reader scrolls up, and follows again at the end", async () => {
    const { box, showLines } = await renderBox();
    scrollTo(box, 100);
    await showLines(30);
    expect(box.scrollTop).toBe(100);

    scrollTo(box, 30 * LINE_PX - BOX_PX);
    await showLines(40);
    expect(box.scrollTop).toBe(40 * LINE_PX);
  });

  it("lets go as the wheel moves up, before the box has scrolled", async () => {
    const { box, showLines } = await renderBox();
    const before = box.scrollTop;
    fireEvent.wheel(box, { deltaY: -100 });
    await showLines(30);
    expect(box.scrollTop).toBe(before);
  });

  it("follows again from Back to latest, while the box still scrolls down", async () => {
    const { box, showLines } = await renderBox();
    scrollTo(box, 0);
    fireEvent.click(screen.getByRole("button", { name: "Back to latest" }));
    scrollTo(box, 100);
    await showLines(30);
    expect(box.scrollTop).toBe(30 * LINE_PX);
  });
});
