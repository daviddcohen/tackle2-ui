import { pollUnlessErrored, pollUntilFirstLoadFails } from "./polling";

const query = (status: "loading" | "error" | "success") => ({
  state: { status },
});

describe("pollUnlessErrored", () => {
  it("pauses while the query is errored", () => {
    expect(pollUnlessErrored(query("success"), 5000)).toBe(5000);
    expect(pollUnlessErrored(query("error"), 5000)).toBe(false);
    expect(pollUnlessErrored(query("success"), false)).toBe(false);
  });
});

describe("pollUntilFirstLoadFails", () => {
  it("stops a query that never loaded once it fails", () => {
    expect(pollUntilFirstLoadFails(undefined, query("loading"), 5000)).toBe(
      5000
    );
    expect(pollUntilFirstLoadFails(undefined, query("error"), 5000)).toBe(
      false
    );
  });

  it("keeps polling a query that has data, also through errors", () => {
    expect(pollUntilFirstLoadFails([], query("error"), 5000)).toBe(5000);
    expect(pollUntilFirstLoadFails({ id: 1 }, query("success"), 5000)).toBe(
      5000
    );
    expect(pollUntilFirstLoadFails({ id: 1 }, query("success"), false)).toBe(
      false
    );
  });
});
