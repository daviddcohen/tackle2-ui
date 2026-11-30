import {
  adminScopes,
  adminViewScopes,
  architectScopes,
  migrationViewScopes,
  migratorScopes,
  projectManagerScopes,
} from "./roles-to-scopes";

const hasSomeScope = (available: string[], required: string[]) =>
  required.some((scope) => available.includes(scope));

const WRITE_VERBS = ["delete", "patch", "post", "put"];

/**
 * The agentic resources of the Hub role seed
 * (tackle2-hub `internal/auth/seed/roles.yaml`): "*" grants every verb,
 * "get" only reads.
 */
const HUB_SEED: Record<string, Record<string, "*" | "get">> = {
  architect: {
    "agentic.agentruns": "*",
    "agentic.agentruns.acp": "*",
    "agentic.agents": "get",
    "agentic.gateways": "get",
    "agentic.skillcollections": "*",
    "agentic.skills": "*",
    "agentic.workflowruns": "*",
    "agentic.workflows": "*",
  },
  migrator: {
    "agentic.agentruns": "*",
    "agentic.agentruns.acp": "*",
    "agentic.agents": "get",
    "agentic.gateways": "get",
    "agentic.skillcollections": "get",
    "agentic.skills": "get",
    "agentic.workflowruns": "*",
    "agentic.workflows": "get",
  },
  projectManager: {
    "agentic.agentruns": "get",
    "agentic.agents": "get",
    "agentic.gateways": "get",
    "agentic.skillcollections": "get",
    "agentic.skills": "get",
    "agentic.workflowruns": "get",
    "agentic.workflows": "get",
  },
};

const ROLE_SCOPES: Record<string, string[]> = {
  architect: architectScopes,
  migrator: migratorScopes,
  projectManager: projectManagerScopes,
};

const agenticScopesOf = (scopes: string[]) =>
  scopes.filter((scope) => scope.startsWith("agentic.")).sort();

const seedScopesOf = (resources: Record<string, "*" | "get">) =>
  Object.entries(resources)
    .flatMap(([resource, verbs]) =>
      (verbs === "*" ? ["get", ...WRITE_VERBS] : ["get"]).map(
        (verb) => `${resource}:${verb}`
      )
    )
    .sort();

describe("role scopes", () => {
  it("allows administrators to use Administration and Migration", () => {
    expect(hasSomeScope(adminScopes, adminViewScopes)).toBe(true);
    expect(hasSomeScope(adminScopes, migrationViewScopes)).toBe(true);
  });

  it("limits architects to the Migration perspective", () => {
    expect(hasSomeScope(architectScopes, adminViewScopes)).toBe(false);
    expect(hasSomeScope(architectScopes, migrationViewScopes)).toBe(true);
  });

  it("gives administrators every agentic verb", () => {
    const resources = Object.keys(HUB_SEED.architect);
    expect(agenticScopesOf(adminScopes)).toEqual(
      seedScopesOf(
        Object.fromEntries(resources.map((resource) => [resource, "*"]))
      )
    );
  });

  it.each(Object.keys(HUB_SEED))(
    "gives the %s role the agentic scopes of the Hub role seed",
    (role) => {
      expect(agenticScopesOf(ROLE_SCOPES[role])).toEqual(
        seedScopesOf(HUB_SEED[role])
      );
    }
  );
});
