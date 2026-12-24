/**
 * The `scaleWide` mock world (`?mockWorld=scaleWide`): the `scale` world
 * (`scale-world.ts`) with more archetypes, applications, Agents and plans, and
 * with skills that reach many of them, to try the skill pages at scale. It is
 * generated from the lists below, so it is the same on every load.
 */
import type {
  Agent,
  EntityId,
  EntityRef,
  HubSkillAssociation,
} from "@app/agentic";
import type { Application, Archetype, Ref } from "@app/api/models";

import { mockApplicationArray } from "../applications";
import { mockArchetypes } from "../archetypes";

import { type StoredPlan, type StoredSkill, db } from "./db";
import { getMockWorld } from "./mock-world";
import { selectPortfolio } from "./portfolio";
import {
  GENERATORS,
  installScaleWorld,
  seedStore,
  skill as scaleSkill,
} from "./scale-world";

// ---------------------------------------------------------------- inventory

const ARCHETYPE_NAMES = [
  "Struts Application",
  "WebLogic Application",
  "WebSphere Application",
  "Tomcat Web Application",
  "Spring MVC Application",
  "Micronaut Service",
  "Vert.x Service",
  "Go Microservice",
  "Python Flask Service",
  "Python Django Application",
  "Ruby on Rails Application",
  "PHP Laravel Application",
  "ASP.NET Web Forms",
  "WCF Service",
  ".NET Core Service",
  "Angular Front End",
  "React Front End",
  "COBOL Batch Program",
  "CICS Transaction",
  "IMS Application",
  "Oracle Forms Application",
  "PL/SQL Package",
  "Mule ESB Flow",
  "Camel Integration",
  "Kafka Streams Service",
];
const PROFILE_NAMES = [
  "OpenShift",
  "OpenJDK 21",
  "Quarkus 3.x",
  "Kubernetes",
  "Serverless",
];
const DOMAINS = [
  "Ledger",
  "Payments",
  "Claims",
  "Policy",
  "Customer",
  "Billing",
  "Treasury",
  "Lending",
  "Risk",
  "Fraud",
  "Onboarding",
  "Reporting",
];
const KINDS = [
  "Service",
  "Gateway",
  "Portal",
  "Batch",
  "API",
  "Processor",
  "Scheduler",
  "Adapter",
];

const WIDE_ARCHETYPES: Archetype[] = ARCHETYPE_NAMES.map((name, index) => {
  const word = name.split(" ")[0];
  return {
    id: 101 + index,
    name,
    description: "",
    comments: "",
    criteria: [],
    tags: [],
    stakeholders: [],
    stakeholderGroups: [],
    applications: [0, 1].map((k) => ({
      id: 20001 + index * 2 + k,
      name: `${DOMAINS[(index + k * 5) % DOMAINS.length]} ${word} ${KINDS[(index + k) % KINDS.length]}`,
    })),
    profiles: [
      {
        id: 921 + index,
        name: `${PROFILE_NAMES[index % PROFILE_NAMES.length]} (${word})`,
        generators: GENERATORS,
      },
    ],
    assessed: false,
  };
});

const WIDE_APPLICATIONS: Application[] = WIDE_ARCHETYPES.flatMap((archetype) =>
  (archetype.applications ?? []).map(({ id, name }) => {
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    return {
      id,
      name,
      archetypes: [{ id: archetype.id, name: archetype.name }],
      repository: {
        kind: "git",
        url: `https://git.example.com/${slug}`,
        branch: "main",
      },
      identities: [
        { id: 401, name: "Source credential 1", role: "source" as const },
      ],
      migrationWave: null,
    };
  })
);

// ------------------------------------------------------------ agents, plans

const agent = (id: EntityId, name: string, skills: EntityRef[]): Agent => ({
  id,
  name,
  description: "",
  model: { id: "1", name: "Claude 3.7 Sonnet" },
  capabilities: [],
  parameters: [],
  skills,
  prompt: "",
});

const ENTERPRISE_SECURITY: EntityRef = {
  id: "105",
  name: "Enterprise security controls",
};
const LEGACY_BATCH: EntityRef = {
  id: "106",
  name: "Legacy batch conventions",
};
const DRAFT_CHECKLIST: EntityRef = {
  id: "107",
  name: "Draft review checklist",
};
const PLANNING_GUIDELINES: EntityRef = {
  id: "108",
  name: "Migration planning guidelines",
};
const CODING_STANDARDS: EntityRef = {
  id: "109",
  name: "Organization coding standards",
};
const VERIFICATION: EntityRef = {
  id: "110",
  name: "Migration Verification",
};

const ASSESSOR = agent("92", "Platform Assessment Agent", []);
const TRANSFORMER = agent("93", "Transformation Agent", []);
const COMPLIANCE = agent("94", "Compliance Review Agent", [
  ENTERPRISE_SECURITY,
]);
const PLANNER = agent("95", "Modernization Planner Agent", [
  PLANNING_GUIDELINES,
]);
const STANDARDS = agent("96", "Code Standards Agent", [CODING_STANDARDS]);

const WIDE_AGENTS: Agent[] = [
  ASSESSOR,
  TRANSFORMER,
  COMPLIANCE,
  PLANNER,
  STANDARDS,
];

const plan = (
  id: string,
  name: string,
  stages: [string, Agent][]
): StoredPlan => ({
  id,
  name,
  description: "",
  stages: stages.map(([stageName, stageAgent], index) => ({
    id: stageName.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
    name: stageName,
    agent: { id: stageAgent.id, name: stageAgent.name },
    instructions: "",
    requiresApproval: false,
    order: index + 1,
  })),
});

const WIDE_PLAN_NAMES = [
  "Struts to Spring Boot",
  "WebLogic to JBoss EAP",
  "Python 2 to 3",
  "Rails upgrade",
  "COBOL to Java (batch)",
  "Oracle Forms to web",
];

const SOURCES = [
  "Struts",
  "WebLogic",
  "WebSphere",
  "Tomcat",
  "Spring MVC",
  "JBoss EAP 6",
  "Java EE 7",
  "Rails 5",
  "Django 2",
  "Python 2",
  ".NET Framework",
  "COBOL batch",
  "Oracle Forms",
  "Mule 3",
  "AngularJS",
  "PHP 5",
];
const TARGETS = [
  "Spring Boot 3",
  "Quarkus 3",
  "OpenShift",
  "JBoss EAP 8",
  "Kubernetes",
];

/** The number of many-plans, and of those (the first) with a Plan stage. */
const MANY_PLANS = 160;
const PLANNED_PLANS = 40;

/** 80 "<source> to <target>", then "<domain>: <source> to <target>". */
const MANY_PLAN_NAMES = [
  ...SOURCES.flatMap((source) =>
    TARGETS.map((target) => `${source} to ${target}`)
  ),
  ...Array.from(
    { length: MANY_PLANS - SOURCES.length * TARGETS.length },
    (_, i) =>
      `${DOMAINS[i % DOMAINS.length]}: ${SOURCES[i % SOURCES.length]} to ${TARGETS[(i + 2) % TARGETS.length]}`
  ),
];

const WIDE_PLANS: StoredPlan[] = [
  ...WIDE_PLAN_NAMES.map((name, index) =>
    plan(`wide-plan-${index + 1}`, name, [
      ["Assess", ASSESSOR],
      ["Transform", TRANSFORMER],
      ["Review security", COMPLIANCE],
    ])
  ),
  ...MANY_PLAN_NAMES.map((name, index) =>
    plan(`many-plan-${index + 1}`, name, [
      ["Assess", ASSESSOR],
      ...(index < PLANNED_PLANS ? [["Plan", PLANNER] as [string, Agent]] : []),
      ["Transform", TRANSFORMER],
      ["Review code", STANDARDS],
    ])
  ),
];

// ------------------------------------------------------------------- skills

const skill = (
  { id, name }: EntityRef,
  loadPolicy: "skill" | "rule",
  description: string,
  associations: HubSkillAssociation[] = []
): StoredSkill =>
  scaleSkill(
    id,
    name,
    loadPolicy,
    description,
    [`# ${name}`, "", description],
    associations
  );

const on = (
  scope: HubSkillAssociation["scope"],
  refs: Ref[]
): HubSkillAssociation[] =>
  refs.map(({ id, name }) => ({ scope, resource: { id, name } }));

/** The world's skills, attached to what the installed inventory lists. */
const wideSkills = (): StoredSkill[] => {
  const archetypes = Object.values(mockArchetypes);
  const targetProfiles = archetypes.flatMap(({ profiles }) => profiles ?? []);
  const applications = selectPortfolio(mockApplicationArray);
  return [
    skill(
      ENTERPRISE_SECURITY,
      "rule",
      "Security controls every migrated application must keep: authentication, secrets, audit logging.",
      [
        ...on("archetype", archetypes),
        ...on("targetProfile", targetProfiles.slice(0, 20)),
        ...on("application", applications.slice(0, 200)),
      ]
    ),
    skill(
      LEGACY_BATCH,
      "skill",
      "Naming and restart conventions for the remaining batch jobs.",
      on("application", applications.slice(0, 1))
    ),
    skill(
      DRAFT_CHECKLIST,
      "skill",
      "A checklist still being written; not used anywhere yet."
    ),
    skill(
      PLANNING_GUIDELINES,
      "skill",
      "How to split a migration into reviewable steps and what every plan must record.",
      [
        ...on("archetype", archetypes.slice(0, 2)),
        ...on("application", applications.slice(50, 53)),
      ]
    ),
    skill(
      CODING_STANDARDS,
      "rule",
      "Naming, logging and error handling rules every migrated codebase must follow."
    ),
    {
      ...VERIFICATION,
      description:
        "Builds the migrated project and fixes build errors until it compiles, then runs tests and runtime verification.",
      sourceType: "oci",
      loadPolicy: "rule",
      associations: [],
      imageRef: "quay.io/konveyor/skills:latest",
      repoPath: "verify",
      operatorManaged: true,
      createTime: "2026-10-01T09:00:00Z",
      updateTime: "2026-10-01T09:00:00Z",
    },
  ];
};

// ------------------------------------------------------------------ install

const excludeSkill = (planId: EntityId, excluded: EntityRef) => {
  const found = db.plans.find(({ id }) => id === planId);
  if (found != null) found.excludedSkills = [excluded];
};

let inventoryInstalled = false;

/**
 * Installs the `scale` world, then adds this world's inventory and its
 * skills, Agents and plans (again after a store reset). Idempotent.
 */
export const installScaleWideWorld = () => {
  installScaleWorld();
  if (!inventoryInstalled) {
    inventoryInstalled = true;
    mockApplicationArray.push(...WIDE_APPLICATIONS);
    WIDE_ARCHETYPES.forEach((archetype) => {
      mockArchetypes[archetype.id] = archetype;
    });
  }
  if (db.skills.some(({ id }) => id === ENTERPRISE_SECURITY.id)) return;
  seedStore(wideSkills(), WIDE_AGENTS, WIDE_PLANS);
  // Migration Proposal Agent and Mainframe Analyzer.
  db.agents
    .filter(({ id }) => id === "1" || id === "90")
    .forEach(({ skills }) => skills.push(ENTERPRISE_SECURITY));
  // Security and compliance.
  db.skillCollections
    .find(({ id }) => id === "4")
    ?.skills.push(ENTERPRISE_SECURITY, CODING_STANDARDS);
  excludeSkill("many-plan-7", PLANNING_GUIDELINES);
  excludeSkill("java-lift-and-shift", {
    id: "13",
    name: "API compatibility checklist",
  });
};

if (getMockWorld().scenario === "scaleWide") installScaleWideWorld();
