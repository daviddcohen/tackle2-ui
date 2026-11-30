import { resetSharedLists } from "@app/api/rest/agentic/lists";

/** Reads held by `stubAgenticPending`, answered after each test. */
const held = new Set<() => void>();
let isBetweenTests = false;

if (typeof afterEach === "function") {
  afterEach(() => {
    isBetweenTests = true;
    held.forEach((release) => release());
    held.clear();
    // A read joined while held must not be joined by the next test.
    resetSharedLists();
  });
  beforeEach(() => {
    isBetweenTests = false;
  });
}

/** True from the end of a test until the next one starts. */
export const betweenTests = () => isBetweenTests;

/**
 * A hold for `stubAgenticPending`: `released` settles when `release` is
 * called, or when the test ends.
 */
export const hold = () => {
  let release = () => {};
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  held.add(release);
  return {
    released,
    release: () => {
      held.delete(release);
      release();
    },
  };
};
