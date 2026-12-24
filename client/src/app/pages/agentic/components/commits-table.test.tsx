import { render, screen } from "@app/test-config/test-utils";

import { CommitsTable } from "./commits-table";

const commit = (url?: string) => ({
  hash: "4f2a9c1",
  message: "Move to Jakarta EE 10",
  stageName: "Migrate",
  url,
});

describe("CommitsTable", () => {
  it("links a commit's hash to its web address", () => {
    render(
      <CommitsTable
        commits={[commit("https://github.com/example/app/commit/4f2a9c1")]}
      />
    );
    expect(screen.getByRole("link", { name: /4f2a9c1/ })).toHaveAttribute(
      "href",
      "https://github.com/example/app/commit/4f2a9c1"
    );
  });

  it.each([
    undefined,
    "javascript:alert(1)",
    "ssh://git@github.com/example/app",
    "/commit/4f2a9c1",
  ])("shows the hash without a link for the address %s", (url) => {
    render(<CommitsTable commits={[commit(url)]} />);
    expect(screen.getByText("4f2a9c1")).toBeVisible();
    expect(screen.queryByRole("link")).toBeNull();
  });
});
