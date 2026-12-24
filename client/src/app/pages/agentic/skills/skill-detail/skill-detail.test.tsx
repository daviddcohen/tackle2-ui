import * as React from "react";
import userEvent from "@testing-library/user-event";
import type { JsonBodyType } from "msw";
import { HttpResponse, http } from "msw/http";
import { MemoryRouter, Route, Routes } from "react-router";

import { DevPaths } from "@app/Paths";
import { Agent, Skill, SkillCollection } from "@app/agentic";
import { HUB_AGENTIC_PATHS } from "@app/api/rest/agentic/paths";
import {
  AgenticFixtures,
  agenticError,
  defaultReply,
  recordAgenticWrites,
  recordProposedRequests,
  stubAgentic,
} from "@app/test-config/agentic-stubs";
import { withoutCapabilities } from "@app/test-config/capabilities";
import {
  act,
  render,
  screen,
  waitFor,
  within,
} from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import SkillDetail from "./skill-detail";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);
jest.mock("react-router", () => jest.requireActual("react-router"));
// react-markdown is ESM only; the page passes it the skill content verbatim.
// The stand-in shows that text, and an image in it as the page's `img`
// component renders it (an `img` element without one).
jest.mock("react-markdown", () => ({
  __esModule: true,
  default: ({
    children,
    components,
  }: {
    children: string;
    components?: { img?: React.ElementType };
  }) => {
    const [, alt, src] = /!\[(.*?)\]\((.*?)\)/.exec(children) ?? [];
    const Image = components?.img ?? "img";
    return (
      <div data-testid="markdown">
        {children}
        {src != null && <Image alt={alt} src={src} />}
      </div>
    );
  },
}));

/** The scopes the user has; undefined means all of them. */
let mockGrantedScopes: string[] | undefined;
jest.mock("@app/auth", () => ({
  ...jest.requireActual("@app/auth"),
  useHasSomeScopes: (scopes: string[]) =>
    mockGrantedScopes?.some((scope) => scopes.includes(scope)) ?? true,
}));

const inlineSkill: Skill = {
  id: "1",
  name: "Spring Boot to Quarkus migration",
  description: "Guidance for Quarkus.",
  sourceType: "inline",
  content: "# Spring Boot to Quarkus\nReplace starters.",
  createTime: "2026-07-15T10:00:00Z",
  updateTime: "2026-08-10T14:30:00Z",
  associations: [
    {
      scope: "targetProfile",
      resource: { id: 11, name: "Quarkus 3.x" },
    },
    { scope: "application", resource: { id: 3, name: "Billing" } },
    {
      scope: "archetype",
      resource: { id: 1, name: "Spring Boot Application" },
    },
    { scope: "agent", resource: { id: "2", name: "Code Migrator" } },
  ],
};

const archetypes = [
  {
    id: 1,
    name: "Spring Boot Application",
    profiles: [{ id: 11, name: "Quarkus 3.x" }],
  },
];

const collections: SkillCollection[] = [
  {
    id: "1",
    name: "Java modernization foundation",
    description: "",
    skills: [
      { id: "1", name: inlineSkill.name },
      { id: "5", name: "EJB to CDI" },
    ],
  },
  {
    id: "2",
    name: "Unrelated collection",
    description: "",
    skills: [{ id: "5", name: "EJB to CDI" }],
  },
];

/** Collection 1 is used by two agents, collection 2 by none. */
const agents = [
  {
    id: "2",
    name: "Code Migrator",
    skillCollections: [{ id: "1", name: "Java modernization foundation" }],
  },
  {
    id: "7",
    name: "Java Code Migrator",
    skillCollections: [{ id: "1", name: "Java modernization foundation" }],
  },
] as Agent[];

const serve = (fixtures: AgenticFixtures = {}) =>
  stubAgentic(server, {
    agents,
    skills: [inlineSkill],
    skillCollections: collections,
    skillPlans: { plans: [] },
    ...fixtures,
  });

/** Serves the skill with these fields changed. */
const serveSkill = (fields: Partial<Skill>) =>
  serve({ skills: [{ ...inlineSkill, ...fields }] });

/** Answers the read of every agent; the Agents list has only those made in the UI. */
const serveEveryAgent = (body: JsonBodyType, status = 200) =>
  server.use(
    http.get(`*${HUB_AGENTIC_PATHS.agents}`, ({ request }) =>
      new URL(request.url).searchParams.has("filter")
        ? undefined
        : HttpResponse.json(body, { status })
    )
  );

/** Nothing uses this skill, so it can be deleted. */
const unused: AgenticFixtures = {
  skills: [{ ...inlineSkill, associations: [] }],
  skillCollections: [],
  agents: agents.map((agent) => ({ ...agent, skills: [] })),
};

beforeEach(() => {
  mockGrantedScopes = undefined;
  serve();
  server.use(
    http.get("/hub/archetypes", () => HttpResponse.json(archetypes)),
    http.get("/hub/applications", () => HttpResponse.json([]))
  );
});

/** Opens the page and waits for its title. */
const openPage = async (search = "") => {
  render(
    <MemoryRouter initialEntries={[`/skills/1${search}`]}>
      <Routes>
        <Route path={DevPaths.skillDetails} element={<SkillDetail />} />
        <Route path={DevPaths.skills} element={<p>Skills list</p>} />
      </Routes>
    </MemoryRouter>
  );
  await screen.findByRole("heading", { level: 1, name: inlineSkill.name });
};

/** Opens the Actions menu and returns one item. */
const openAction = async (name: string) => {
  await userEvent.click(screen.getByRole("button", { name: "Actions" }));
  return screen.findByRole("menuitem", { name });
};
const actionNames = async () => {
  await userEvent.click(screen.getByRole("button", { name: "Actions" }));
  return screen.getAllByRole("menuitem").map((item) => item.textContent);
};

/** The Usage fact: jsdom puts a space around every element in a name. */
const findUsage = (text: string) =>
  screen.findByRole("link", {
    name: (name) => name.replace(/\s+,/g, ",") === text,
  });

describe("SkillDetail", () => {
  it("shows the description, the facts and the content without its frontmatter", async () => {
    serveSkill({
      content:
        '---\nname: "spring-boot"\ndescription: "Guidance."\n---\n\n# Spring Boot to Quarkus',
    });
    await openPage();

    expect(screen.getByText("Guidance for Quarkus.")).toBeInTheDocument();
    expect(screen.getByText("Inline")).toBeInTheDocument();
    expect(screen.getByText("Available when needed")).toBeInTheDocument();
    expect(screen.getByText("Created")).toBeInTheDocument();
    expect(screen.getByText("Updated")).toBeInTheDocument();
    expect(screen.getByTestId("markdown").textContent).toBe(
      "# Spring Boot to Quarkus"
    );

    await userEvent.click(
      await findUsage(
        "1 agent, 1 collection, 1 archetype, 1 target profile, 1 application"
      )
    );
    expect(
      await screen.findByRole("tab", { name: "Usage", selected: true })
    ).toBeInTheDocument();
  });

  it("loads no image the content names, and shows its text", async () => {
    serveSkill({ content: "![Diagram](https://example.com/layers.png)" });
    await openPage();
    const content = screen.getByTestId("markdown");
    expect(content.querySelector("img")).toBeNull();
    expect(content).toHaveTextContent(/Diagram$/);
  });

  it("shows where a skill from a repository comes from", async () => {
    serveSkill({
      sourceType: "git",
      content: undefined,
      repoUrl: "git@github.com:konveyor/rulesets.git",
      repoPath: "default/jakarta-ee",
    });
    await openPage();
    expect(screen.getByText("Git")).toBeInTheDocument();
    // The URL is not a web address, so it is not a link.
    expect(
      screen.getByText("git@github.com:konveyor/rulesets.git").closest("a")
    ).toBeNull();
    expect(screen.getByText("default/jakarta-ee")).toBeInTheDocument();
  });

  it("shows where a skill from an image comes from", async () => {
    serveSkill({
      sourceType: "oci",
      content: undefined,
      imageRef: "quay.io/konveyor/skills:latest",
      repoPath: "javaee-to-quarkus",
    });
    await openPage();
    expect(screen.getByText("OCI image")).toBeInTheDocument();
    expect(
      screen.getByText("quay.io/konveyor/skills:latest")
    ).toBeInTheDocument();
    expect(screen.getByText("javaee-to-quarkus")).toBeInTheDocument();
  });

  it("says the skill is not ready, with the Hub's reason", async () => {
    const message = "inline content is not a valid skill: no YAML frontmatter";
    serveSkill({ readiness: { ready: false, message } });
    await openPage();
    expect(
      screen.getByRole("heading", { name: /This skill is not ready/ })
    ).toBeInTheDocument();
    expect(screen.getByText(message)).toBeInTheDocument();
  });

  it.each([
    ["collections", { skillCollections: agenticError(403) }],
    ["attachments", { skills: [{ ...inlineSkill, associations: undefined }] }],
  ])(
    "says usage is Unavailable, not None, when the %s cannot be read",
    async (_, unread) => {
      serve({ ...unused, ...unread });
      await openPage();
      expect(await screen.findByText("Unavailable")).toBeInTheDocument();
    }
  );

  it("does not say None when only the agents made outside the UI are unknown", async () => {
    serve(unused);
    serveEveryAgent({ message: "Forbidden" }, 403);
    await openPage();
    expect(await screen.findByText("Unavailable")).toBeInTheDocument();
  });

  it("keeps Delete off while the skill is in use, with the reason", async () => {
    await openPage();
    await findUsage(
      "1 agent, 1 collection, 1 archetype, 1 target profile, 1 application"
    );
    const remove = await openAction("Delete");
    expect(remove).toHaveAttribute("aria-disabled", "true");
    await userEvent.hover(remove);
    expect(
      await screen.findByText(
        "This skill is attached to 1 agent, 1 archetype, 1 target profile, and 1 application, and is in 1 skill collection. Remove it from them before deleting it."
      )
    ).toBeInTheDocument();
  });

  it("counts an agent the Agents list leaves out, and keeps Delete off for it", async () => {
    serve(unused);
    serveEveryAgent([
      {
        metadata: { name: "gitops-agent" },
        spec: { image: "agent", skillCards: [{ ref: "1" }] },
      },
    ]);
    await openPage();

    expect(await findUsage("1 agent")).toBeInTheDocument();
    await userEvent.hover(await openAction("Delete"));
    expect(
      await screen.findByText("Used by gitops-agent.")
    ).toBeInTheDocument();
  });

  it.each([
    [
      "a collection takes it from an image",
      { generatedBy: "bundle" },
      "Managed by skill collection Konveyor bundle.",
    ],
    [
      "Konveyor manages it",
      { operatorManaged: true },
      "Managed by Konveyor. Changes are reverted automatically.",
    ],
  ])("cannot be edited or deleted when %s", async (_, managed, reason) => {
    serve({
      ...unused,
      skills: [{ ...inlineSkill, associations: [], ...managed }],
      skillCollections: [
        {
          id: "bundle",
          name: "Konveyor bundle",
          description: "",
          skills: [{ id: "1", name: inlineSkill.name }],
          image: "quay.io/konveyor/skills:latest",
        },
      ],
    });
    await openPage();
    const edit = await openAction("Edit");
    expect(edit).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("menuitem", { name: "Delete" })).toHaveAttribute(
      "aria-disabled",
      "true"
    );
    await userEvent.hover(edit);
    expect(await screen.findByText(reason)).toBeInTheDocument();
  });

  it("deletes the skill and leaves for the list", async () => {
    serve(unused);
    const writes = recordAgenticWrites(server, "skills", {
      delete: defaultReply,
    });
    await openPage();
    const remove = await openAction("Delete");
    await waitFor(() =>
      expect(remove).not.toHaveAttribute("aria-disabled", "true")
    );
    await userEvent.click(remove);
    await userEvent.click(
      within(await screen.findByRole("dialog")).getByRole("button", {
        name: "Delete",
      })
    );
    expect(await screen.findByText("Skills list")).toBeInTheDocument();
    expect(writes.delete).toEqual(["1"]);
  });

  it("opens Test agent with the skill picked", async () => {
    serve(unused);
    await openPage();
    await userEvent.click(await openAction("Test with an agent"));
    expect(
      within(
        await screen.findByRole("dialog", { name: "Test agent" })
      ).getByRole("button", { name: `Remove ${inlineSkill.name}` })
    ).toBeInTheDocument();
  });

  it("with every capability off, offers no Test with an agent", async () => {
    withoutCapabilities();
    await openPage();
    expect(await actionNames()).toEqual(["Edit", "Delete"]);
  });

  it.each([
    ["agentic.agentruns:post", ["Test with an agent"]],
    ["agentic.skills:put", ["Edit", "Delete"]],
  ])("offers only what the right %s allows", async (scope, names) => {
    mockGrantedScopes = [scope];
    await openPage();
    expect(await actionNames()).toEqual(names);
  });

  it.each([
    ["Edit", /^Name/],
    ["Test with an agent", /^Task/],
  ])(
    "deleted elsewhere, keeps %s open until it closes, then says not found",
    async (action, label) => {
      let isDeleted = false;
      let missing = 0;
      serve({
        ...unused,
        skills: ({ id }) => {
          if (!isDeleted || id == null) return [inlineSkill];
          missing += 1;
          return agenticError(404);
        },
      });
      await openPage();
      await userEvent.click(await openAction(action));
      const field = within(await screen.findByRole("dialog")).getByRole(
        "textbox",
        { name: label }
      );
      await userEvent.type(field, " typed");

      isDeleted = true;
      act(() => {
        window.dispatchEvent(new Event("focus"));
      });
      await waitFor(() => expect(missing).toBe(1));
      await act(async () => {});
      expect(field).toBeInTheDocument();
      expect(field).toHaveDisplayValue(/ typed$/);

      await userEvent.keyboard("{Escape}");
      expect(
        await screen.findByRole("heading", { name: "Skill not found" })
      ).toBeInTheDocument();
    }
  );
});

describe("SkillDetail, Usage tab", () => {
  it("with every capability off, shows its agents only and requests no proposed route", async () => {
    withoutCapabilities();
    serve({ plans: [] });
    const proposed = recordProposedRequests(server);
    await openPage("?tab=usage");

    const attachedTo = await screen.findByRole("region", {
      name: "Attached to (1)",
    });
    expect(
      within(attachedTo)
        .getAllByRole("link")
        .map((link) => link.textContent)
    ).toEqual(["Code Migrator"]);
    expect(
      await screen.findByText(
        "No agent or skill collection gives this skill to a migration plan."
      )
    ).toBeInTheDocument();
    proposed.stop();
    expect(proposed.sent).toEqual([]);
  });

  it("with every capability off, finds the plans through the agents of their stages", async () => {
    withoutCapabilities();
    serve({
      plans: [
        {
          id: "to-quarkus",
          name: "Spring Boot to Quarkus",
          description: "",
          stages: [
            {
              id: "stage-1",
              name: "Migrate",
              agent: { id: "2", name: "Code Migrator" },
              instructions: "",
              requiresApproval: false,
              order: 1,
            },
          ],
        },
      ],
    });
    await openPage("?tab=usage");

    const grid = await screen.findByRole("grid", {
      name: "Used in migration plans",
    });
    // The skill is attached to the agent and is in the agent's collection.
    expect(within(grid).getAllByRole("row")[1]).toHaveTextContent(
      "Spring Boot to QuarkusStage 1: MigrateRun by Code MigratorAgent: Code MigratorCollection: Java modernization foundation"
    );
  });

  it("does not say unused when the plans cannot be read, and reads them on Try again", async () => {
    serve({ skillPlans: agenticError(403) });
    await openPage("?tab=usage");

    const retry = await screen.findByRole("button", { name: "Try again" });
    const none = /^No agent, skill collection/;
    expect(screen.queryByText(none)).toBeNull();
    serve();
    await userEvent.click(retry);
    expect(await screen.findByText(none)).toBeInTheDocument();
  });
});
