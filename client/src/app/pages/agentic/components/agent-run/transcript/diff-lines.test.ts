import { diffLineText, diffLines } from "./diff-lines";

const shown = (oldText: string | undefined, newText: string) =>
  diffLines({ path: "f", oldText, newText }).map(diffLineText);

describe("diffLines", () => {
  it("shows each change with three lines around it, and leaves out the rest", () => {
    expect(
      shown(
        "1\n2\n3\n4\n5\n6\n7\n8\n9\n10\n",
        "one\n2\n3\n4\n5\n6\n7\n8\n9\nten\n"
      )
    ).toEqual([
      "-1",
      "+one",
      " 2",
      " 3",
      " 4",
      "...",
      " 7",
      " 8",
      " 9",
      "-10",
      "+ten",
    ]);
  });

  it("shows every line of a new file as added", () => {
    expect(shown(undefined, "one\ntwo\n")).toEqual(["+one", "+two"]);
  });
});
