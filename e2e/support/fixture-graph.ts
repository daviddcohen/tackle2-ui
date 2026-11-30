/**
 * The mock fixture graph (agentic entities plus the Hub applications and
 * archetypes they reference), read through the mock API. Call it on any
 * loaded app page: the MSW worker only answers requests made by the page.
 */
import type { Page } from "@playwright/test";

export interface Named {
  id: string | number;
  name: string;
}
export interface FixtureGraph {
  skills: (Named & {
    associations?: { scope: string; resource: { id: number } }[];
  })[];
  collections: Named[];
  agents: (Named & { skills: Named[]; skillCollections?: Named[] })[];
  plans: (Named & { stages: Named[] })[];
  runs: (Named & {
    planId: string;
    applications: Named[];
    stageRuns: { stageId: string }[];
  })[];
  applications: Named[];
  archetypes: (Named & { profiles?: Named[] })[];
}

/**
 * Reads the whole fixture graph from the mock API: the configuration plane
 * as Hub resources (named by `metadata.name`, shown by their display name),
 * the execution plane from the prototype routes.
 */
export const fixtureGraph = (page: Page): Promise<FixtureGraph> =>
  page.evaluate(async () => {
    interface Resource {
      metadata: { name: string; annotations?: Record<string, string> };
      spec: {
        displayName?: string;
        skillCards?: { ref: string }[];
        skillCollections?: { ref: string }[];
      };
    }
    const fetchData = async (path: string) => {
      const response = await fetch(`/hub/${path}`);
      if (!response.ok) throw new Error(`${path}: ${response.status}`);
      return response.json();
    };
    const named = ({ metadata, spec }: Resource) => ({
      id: metadata.name,
      name:
        spec.displayName ||
        metadata.annotations?.["konveyor.io/display-name"] ||
        metadata.name,
    });
    const [
      cards,
      attachments,
      collectionResources,
      agentResources,
      plans,
      runs,
      applications,
      archetypes,
    ] = await Promise.all(
      [
        "agentic/skills",
        "agentic/skillattachments",
        "agentic/skillcollections",
        "agentic/agents?filter=managed:true",
        "prototype/agentic/plans",
        "prototype/agentic/plan-runs",
        "applications",
        "archetypes",
      ].map(fetchData)
    );
    const refsOf = (refs: { ref: string }[] | undefined, all: Named[]) =>
      (refs ?? []).map(
        ({ ref }) => all.find(({ id }) => id === ref) ?? { id: ref, name: ref }
      );
    const skills = (cards as Resource[]).map((card) => ({
      ...named(card),
      associations: (
        attachments as {
          skill: string;
          scope: string;
          resource: { id: number };
        }[]
      )
        .filter(({ skill }) => skill === card.metadata.name)
        .map(({ scope, resource }) => ({ scope, resource })),
    }));
    const collections = (collectionResources as Resource[]).map(named);
    const agents = (agentResources as Resource[]).map((agent) => ({
      ...named(agent),
      skills: refsOf(agent.spec.skillCards, skills),
      skillCollections: refsOf(agent.spec.skillCollections, collections),
    }));
    const appIds = new Set<number>([
      ...applications.map((application: { id: number }) => application.id),
      ...skills.flatMap((skill) =>
        skill.associations
          .filter((association) => association.scope === "application")
          .map((association) => association.resource.id)
      ),
      ...runs.flatMap((run: { applications: { id: number }[] }) =>
        run.applications.map((application) => application.id)
      ),
    ]);
    const allApplications = await Promise.all(
      [...appIds].map((id) => fetchData(`applications/${id}`))
    );
    return {
      skills,
      collections,
      agents,
      plans,
      runs,
      applications: allApplications,
      archetypes,
    };
  });
