import userEvent from "@testing-library/user-event";
import { rest } from "msw";

import { Archetype } from "@app/api/models";
import { screen } from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import { openKebab, renderPage, serve } from "./target-profiles-page.helpers";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);
jest.mock("react-router-dom", () => jest.requireActual("react-router-dom"));
jest.mock("@app/Constants", () => ({
  ...jest.requireActual("@app/Constants"),
  isAgenticEnabled: false,
}));
jest.mock("@app/auth", () => ({
  ...jest.requireActual("@app/auth"),
  useHasSomeScopes: () => true,
}));

const archetype: Archetype = {
  id: 1,
  name: "Java EE Application",
  description: "",
  comments: "",
  tags: [],
  criteria: [],
  profiles: [
    {
      id: 11,
      name: "Quarkus 3.x",
      generators: [{ id: 2, name: "OpenShift manifests" }],
    },
  ],
};

describe("TargetProfilesPage without the agentic API", () => {
  it("keeps the generators and analysis profile actions", async () => {
    serve({
      archetypeResolver: (_req, res, ctx) => res(ctx.json(archetype)),
    });
    server.use(
      rest.get("/hub/generators", (_req, res, ctx) =>
        res(ctx.json([{ id: 2, name: "OpenShift manifests" }]))
      )
    );
    renderPage();

    const items = await openKebab("Quarkus 3.x");
    expect(items.map((item) => item.textContent)).toEqual([
      "Rename",
      "Manage generators",
      "Assign analysis profile",
      "Delete",
    ]);

    await userEvent.click(items[1]);
    expect(
      await screen.findByRole("dialog", {
        name: "Manage generators for Quarkus 3.x",
      })
    ).toBeInTheDocument();
  });
});
