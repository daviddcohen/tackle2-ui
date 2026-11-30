import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import {
  DescriptionList,
  DescriptionListDescription,
  DescriptionListGroup,
} from "@patternfly/react-core";

import { Skill } from "@app/agentic";
import { Archetype } from "@app/api/models";
import { stubAgentic, stubAgenticError } from "@app/test-config/agentic-stubs";
import { withCapabilities } from "@app/test-config/capabilities";
import { render, screen, within } from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import { ArchetypeSkills, ArchetypeSkillsTerm } from "../archetype-skills";

const linkTo = (pathname: string) => ({ to: pathname });

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);
jest.mock("react-router-dom", () => jest.requireActual("react-router-dom"));
jest.mock("@app/Constants", () => ({
  ...jest.requireActual("@app/Constants"),
  isAgenticEnabled: true,
}));

const mockGrantedScopes = { all: true };
jest.mock("@app/auth", () => ({
  ...jest.requireActual("@app/auth"),
  useHasSomeScopes: () => mockGrantedScopes.all,
}));

const archetype: Archetype = {
  id: 1,
  name: "Java EE Application",
  description: "",
  comments: "",
  tags: [],
  criteria: [],
  profiles: [{ id: 11, name: "Quarkus 3.x", generators: [] }],
};

const skill = (
  id: string,
  name: string,
  associations: Skill["associations"],
  loadPolicy?: Skill["loadPolicy"]
): Skill => ({
  id,
  name,
  description: "",
  sourceType: "inline",
  loadPolicy,
  associations,
});

const onArchetype = {
  scope: "archetype" as const,
  resource: { id: 1, name: "Java EE Application" },
};
const onProfile = {
  scope: "targetProfile" as const,
  resource: { id: 11, name: "Quarkus 3.x" },
};

const serveSkillList = (skills: Skill[]) => stubAgentic(server, { skills });

const onManageSkills = jest.fn();

const renderFact = (value: Archetype = archetype) =>
  render(
    <MemoryRouter>
      <DescriptionList>
        <DescriptionListGroup>
          <ArchetypeSkillsTerm
            archetype={value}
            linkTo={linkTo}
            onManageSkills={onManageSkills}
          />
          <DescriptionListDescription>
            <ArchetypeSkills archetype={value} linkTo={linkTo} />
          </DescriptionListDescription>
        </DescriptionListGroup>
      </DescriptionList>
    </MemoryRouter>
  );

beforeEach(() => {
  mockGrantedScopes.all = true;
  onManageSkills.mockClear();
});

describe("ArchetypeSkills", () => {
  it("shows only the archetype's own skills, as links by name", async () => {
    serveSkillList([
      skill("3", "Jakarta EE namespace migration", [onArchetype, onProfile]),
      skill("5", "Build validation standards", [onArchetype], "rule"),
      skill("7", "Quarkus best practices", [onProfile]),
      skill("9", "Elsewhere", [
        { scope: "archetype", resource: { id: 2, name: "Other" } },
      ]),
    ]);
    renderFact();

    // A rule's label says so in its name; a skill agents open when needed does not.
    const first = await screen.findByRole("link", {
      name: "Build validation standards (Always followed)",
    });
    expect(first).toHaveAttribute("href", "/skills/5");
    expect(screen.getAllByRole("link").map((link) => link.textContent)).toEqual(
      [
        "Build validation standards (Always followed)",
        "Jakarta EE namespace migration",
      ]
    );
    // A target profile's skills are not the archetype's.
    expect(screen.queryByText("Quarkus best practices")).toBeNull();
    expect(screen.queryByText("Elsewhere")).toBeNull();
  });

  it("lists no target profile skills for an archetype with several", async () => {
    serveSkillList([
      skill("3", "Jakarta EE namespace migration", [onArchetype]),
      skill("7", "Quarkus best practices", [onProfile]),
      skill("8", "OpenShift deployment conventions", [
        { scope: "targetProfile", resource: { id: 12, name: "OpenJDK 21" } },
      ]),
    ]);
    renderFact({
      ...archetype,
      profiles: [
        { id: 11, name: "Quarkus 3.x", generators: [] },
        { id: 12, name: "OpenJDK 21", generators: [] },
      ],
    });

    expect(
      await screen.findByRole("link", {
        name: "Jakarta EE namespace migration",
      })
    ).toBeInTheDocument();
    expect(screen.getAllByRole("link")).toHaveLength(1);
    expect(screen.queryByText("Quarkus best practices")).toBeNull();
    expect(screen.queryByText("OpenShift deployment conventions")).toBeNull();
  });

  it("opens Manage skills for the archetype from the term's line", async () => {
    serveSkillList([
      skill("3", "Jakarta EE namespace migration", [onArchetype]),
    ]);
    renderFact();

    const manage = await screen.findByRole("button", {
      name: "Manage skills for Java EE Application",
    });
    expect(manage).toHaveAttribute("id", "manage-skills-archetype-1");
    expect(manage).toHaveTextContent("Manage skills");
    // On the term's line, with the help; the value holds the labels only.
    expect(within(screen.getByRole("term")).getAllByRole("button")).toEqual([
      screen.getByRole("button", { name: "More about archetype skills" }),
      manage,
    ]);
    expect(
      within(screen.getByRole("definition")).queryByRole("button")
    ).toBeNull();
    // The line (a Split, so a div) is the dt's only child, so it spans the
    // term's line: PatternFly's span around term children would keep it to
    // its text.
    const term = screen.getByRole("term");
    expect(term.children).toHaveLength(1);
    const line = term.children[0];
    expect(line.tagName).toBe("DIV");
    expect(line).toContainElement(manage);

    await userEvent.click(manage);
    expect(onManageSkills).toHaveBeenLastCalledWith({
      scope: "archetype",
      id: 1,
      name: "Java EE Application",
    });
  });

  it("says None with no skills, and keeps Manage skills", async () => {
    serveSkillList([]);
    renderFact();

    expect(await screen.findByText("None")).toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: "Manage skills for Java EE Application",
      })
    ).toBeInTheDocument();
  });

  it("says Unavailable, not None, when skills cannot be loaded", async () => {
    stubAgenticError(server, "skills", 403);
    renderFact();

    expect(await screen.findByText("Unavailable")).toBeInTheDocument();
    expect(screen.queryByText("None")).toBeNull();
  });

  it("offers no Manage skills without write scopes, and keeps the links", async () => {
    mockGrantedScopes.all = false;
    serveSkillList([
      skill("3", "Jakarta EE namespace migration", [onArchetype]),
    ]);
    renderFact();

    expect(
      await screen.findByRole("link", {
        name: "Jakarta EE namespace migration",
      })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", {
        name: "Manage skills for Java EE Application",
      })
    ).toBeNull();
  });
});

describe("ArchetypeSkillsTerm help", () => {
  it("says archetype skills reach every target profile, and links to the profiles", async () => {
    serveSkillList([]);
    renderFact();

    await userEvent.click(
      screen.getByRole("button", { name: "More about archetype skills" })
    );
    expect(
      await screen.findByText(
        /whichever target profile the run uses\. Each target profile adds its own skills when a run uses it/
      )
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "View target profiles" })
    ).toHaveAttribute("href", "/archetypes/1/target-profiles");
  });
});

describe("ArchetypeSkills on a server that keeps no attached skills", () => {
  it("reads Unavailable, requests no skills and offers no Manage skills", () => {
    withCapabilities({ hubScopeSkills: false });
    const requested = jest.fn();
    stubAgentic(server, {
      skills: () => {
        requested();
        return [];
      },
    });
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <DescriptionList>
            <DescriptionListGroup>
              <ArchetypeSkillsTerm
                archetype={archetype}
                linkTo={linkTo}
                onManageSkills={onManageSkills}
              />
              <DescriptionListDescription>
                <ArchetypeSkills archetype={archetype} linkTo={linkTo} />
              </DescriptionListDescription>
            </DescriptionListGroup>
          </DescriptionList>
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(
      within(screen.getByRole("definition")).getByText("Unavailable")
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Manage skills/ })).toBeNull();
    // A skills query starts fetching as it mounts; none did.
    expect(queryClient.isFetching()).toBe(0);
    expect(requested).not.toHaveBeenCalled();
  });
});
