/**
 * The `scale` mock world (`?mockWorld=scale`): the configured world with many
 * generated applications and plan runs, to try the agentic pages and the Run
 * migration plan dialog at scale. It is generated from the lists below, so it
 * is the same on every load.
 *
 * `&mockStage=2` (`SCALE_CANCELED_STAGE`): every run that had not ended is
 * canceled. `&mockStage=3` (`SCALE_FRESH_STAGE`): no run yet.
 */
import type {
  Agent,
  EntityId,
  HubSkillAssociation,
  RunStatus,
} from "@app/agentic";
import type { Application, Ref, TargetProfile } from "@app/api/models";

import { mockApplicationArray } from "../applications";
import { mockArchetypes } from "../archetypes";
import { mockBusinessServices } from "../dev-support";

import { type StoredPlan, type StoredSkill, db } from "./db";
import { type PlanRunTemplate, mockMigrationPlans } from "./fixtures";
import { getMockWorld } from "./mock-world";
import { selectPortfolio } from "./portfolio";

const isScaleWorld = () => getMockWorld().scenario === "scale";

/**
 * The stage (`?mockStage=`) at which the scale world's runs that had not
 * ended are canceled when the world is seeded.
 */
export const SCALE_CANCELED_STAGE = 2;

/**
 * The stage (`?mockStage=`) from which the scale world is seeded with no
 * plan run, before its first start.
 */
export const SCALE_FRESH_STAGE = 3;

// ---------------------------------------------------------------- inventory

export const GENERATORS: Ref[] = [
  { id: 1, name: "Container build assets" },
  { id: 2, name: "OpenShift manifests" },
];

interface ArchetypeSpec {
  archetype: Ref;
  tag: Ref;
  count: number;
  suffixes: string[];
  /** The target profiles the world adds to the archetype. */
  profiles?: TargetProfile[];
}

/**
 * The target profiles added for Java lift and shift alone: four more on
 * Java EE (907 to 910) and four on Legacy Java (911 to 914).
 */
const LIFT_AND_SHIFT_ADDED: readonly number[] = [
  907, 908, 909, 910, 911, 912, 913, 914,
];

const ARCHETYPES: ArchetypeSpec[] = [
  {
    archetype: { id: 1, name: "Java EE Application" },
    tag: { id: 1, name: "Java EE" },
    count: 56,
    suffixes: ["Portal", "Workbench", "Back Office", "Case Manager", "Admin"],
    profiles: [
      {
        id: 901,
        name: "JBoss EAP 8 on OpenShift",
        generators: GENERATORS,
        analysisProfile: { id: 3, name: "Java EE lift and shift" },
      },
      {
        id: 907,
        name: "WildFly 31 on OpenShift",
        generators: GENERATORS,
        analysisProfile: { id: 3, name: "Java EE lift and shift" },
      },
      {
        id: 908,
        name: "Open Liberty on OpenShift",
        generators: GENERATORS,
        analysisProfile: { id: 3, name: "Java EE lift and shift" },
      },
      {
        id: 909,
        name: "JBoss EAP 7.4 on OpenShift",
        generators: GENERATORS,
        analysisProfile: { id: 3, name: "Java EE lift and shift" },
      },
      {
        id: 910,
        name: "Tomcat 10 on OpenShift",
        generators: GENERATORS,
        analysisProfile: { id: 3, name: "Java EE lift and shift" },
      },
    ],
  },
  {
    archetype: { id: 2, name: "Spring Boot Application" },
    tag: { id: 2, name: "Spring Boot" },
    count: 40,
    suffixes: ["Service", "API", "Processor", "Gateway"],
    profiles: [
      {
        id: 902,
        name: "Spring Boot 3 on OpenShift",
        generators: GENERATORS,
        analysisProfile: { id: 4, name: "Spring Boot 3 modernization" },
      },
      {
        id: 906,
        name: "OpenJDK 21 on OpenShift",
        generators: GENERATORS,
        analysisProfile: { id: 3, name: "Java EE lift and shift" },
      },
    ],
  },
  {
    archetype: { id: 3, name: "Legacy Java Application" },
    tag: { id: 3, name: "Legacy Java" },
    count: 22,
    suffixes: ["Batch", "Scheduler"],
    profiles: [
      {
        id: 905,
        name: "Java 11 on OpenShift",
        generators: GENERATORS,
        analysisProfile: { id: 5, name: "Legacy Java runtime modernization" },
      },
      {
        id: 911,
        name: "Java 8 on RHEL 9",
        generators: GENERATORS,
        analysisProfile: { id: 5, name: "Legacy Java runtime modernization" },
      },
      {
        id: 912,
        name: "Java 11 on RHEL 9",
        generators: GENERATORS,
        analysisProfile: { id: 5, name: "Legacy Java runtime modernization" },
      },
      {
        id: 913,
        name: "Tomcat 9 on OpenShift",
        generators: GENERATORS,
        analysisProfile: { id: 5, name: "Legacy Java runtime modernization" },
      },
      {
        id: 914,
        name: "WebSphere Liberty on OpenShift",
        generators: GENERATORS,
        analysisProfile: { id: 5, name: "Legacy Java runtime modernization" },
      },
    ],
  },
  {
    archetype: { id: 4, name: ".NET Framework Application" },
    tag: { id: 4, name: ".NET Framework" },
    count: 24,
    suffixes: ["Web API", "WCF Service", "Desktop Services", "Reports"],
    profiles: [
      {
        id: 903,
        name: "Windows containers on OpenShift",
        generators: GENERATORS,
        analysisProfile: { id: 7, name: ".NET lift and shift" },
      },
    ],
  },
  {
    archetype: { id: 5, name: "Node.js Service" },
    tag: { id: 5, name: "Node.js" },
    count: 18,
    suffixes: ["BFF", "Events API", "Webhooks", "Edge Service"],
    profiles: [
      {
        id: 904,
        name: "Node.js 22 on OpenShift Serverless",
        generators: GENERATORS,
        analysisProfile: { id: 8, name: "Node.js runtime modernization" },
      },
    ],
  },
];

/** Business domains, each with its business service (`mockBusinessServices` id). */
const DOMAINS: [string, number][] = [
  ["Claims Intake", 3],
  ["Policy Quote", 2],
  ["Premium Billing", 5],
  ["Customer Profile", 1],
  ["Order Fulfillment", 4],
  ["Payment Authorization", 9],
  ["Card Disputes", 9],
  ["Partner Onboarding", 6],
  ["Underwriting Rules", 7],
  ["Document Capture", 8],
  ["Branch Teller", 10],
  ["Loan Origination", 10],
  ["Settlement Netting", 11],
  ["Advisor Scheduling", 12],
  ["Credit Risk", 13],
  ["Fraud Screening", 13],
  ["Agent Commissions", 6],
  ["Reinsurance Treaty", 7],
  ["Account Statements", 8],
  ["Customer Notifications", 1],
  ["Product Catalog", 4],
  ["Invoice Reconciliation", 5],
  ["Wire Transfers", 9],
  ["Collateral Valuation", 13],
  ["Claims Adjuster", 3],
  ["Policy Renewal", 2],
];

const PRIORITY_TAGS: Ref[] = [
  { id: 81, name: "Priority 1" },
  { id: 82, name: "Priority 2" },
  { id: 83, name: "Priority 3" },
];

/** Domains whose applications handle card data (the PCI skill). */
const PCI_DOMAINS = [
  "Payment Authorization",
  "Card Disputes",
  "Wire Transfers",
];

/**
 * The Java EE applications of these domains share one Git repository (one
 * folder each), so a start on them shows the shared repository rule: each
 * pushes to the target branch followed by its name and id.
 */
const SHARED_REPOSITORY_DOMAINS = ["Claims Intake", "Claims Adjuster"];

/**
 * Two of them renamed: one whose name gives the same branch part as
 * another's on that repository ("claims-adjuster-workbench"), and one with
 * a non-ASCII name, as imported inventories have.
 */
const RENAMED: Record<string, string> = {
  "Claims Adjuster Admin": "Claims-Adjuster Workbench",
  "Claims Intake Case Manager": "Claims Intake Case Manager (Zürich)",
};

const generated: {
  application: Application;
  domain: string;
  /** Can run: has a Git repository and a source credential. */
  eligible: boolean;
}[] = ARCHETYPES.flatMap(({ archetype, tag, count, suffixes }) =>
  Array.from({ length: count }, (_, k) => {
    const wave = (k + archetype.id) % 4;
    const [domain, serviceId] =
      DOMAINS[(k + archetype.id * 5) % DOMAINS.length];
    // Unique within the archetype: two k with one domain differ in suffix.
    const suffix =
      suffixes[(Math.floor(k / DOMAINS.length) + k) % suffixes.length];
    const generatedName = `${domain} ${suffix}`;
    const name = RENAMED[generatedName] ?? generatedName;
    const slug = generatedName.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    const blocked = count - k; // 1: no repository, 2: not Git, 3: no credential
    const credential = (k + archetype.id) % 19;
    const application: Application = {
      id: 0, // numbered below
      name,
      description: `${tag.name} application for ${domain.toLowerCase()}.`,
      businessService: mockBusinessServices[serviceId - 1],
      tags: [tag, PRIORITY_TAGS[(k + archetype.id) % 3]],
      archetypes: [archetype],
      ...(blocked === 1
        ? {}
        : {
            repository:
              blocked === 2
                ? {
                    kind: "subversion",
                    url: `https://svn.example.com/${slug}/trunk`,
                  }
                : SHARED_REPOSITORY_DOMAINS.includes(domain) &&
                    archetype.id === 1
                  ? // One repository, an application per folder.
                    {
                      kind: "git",
                      url: `https://git.example.com/claims-platform${k % 2 === 0 ? ".git" : ""}`,
                      branch: "main",
                      path: `/${slug}`,
                    }
                  : {
                      kind: "git",
                      url: `https://git.example.com/${slug}`,
                      branch: k % 6 === 5 ? "develop" : "main",
                    },
          }),
      ...(blocked === 3
        ? {}
        : {
            identities: [
              {
                id: 401 + credential,
                name: `Source credential ${credential + 1}`,
                role: "source" as const,
              },
            ],
          }),
      migrationWave: { id: 501 + wave, name: `Wave ${wave + 1}` },
    };
    return { application, domain, eligible: blocked > 3 };
  })
);
generated.forEach((entry, index) => {
  entry.application.id = 10001 + index;
});

/**
 * Java EE applications that also run on a legacy Java runtime, so they are
 * in Legacy Java Application too.
 */
const ALSO_LEGACY_JAVA: readonly number[] = [
  10045, 10047, 10049, 10050, 10051, 10052, 10053, 10054, 10055, 10056,
];
const LEGACY_JAVA = ARCHETYPES.find(({ archetype }) => archetype.id === 3)!;
generated
  .filter(({ application }) => ALSO_LEGACY_JAVA.includes(application.id))
  .forEach(({ application, domain }) => {
    application.description = `Java EE application on a legacy Java runtime for ${domain.toLowerCase()}.`;
    application.tags = [
      ...(application.tags ?? []).slice(0, 1),
      LEGACY_JAVA.tag,
      ...(application.tags ?? []).slice(1),
    ];
    application.archetypes = [
      ...(application.archetypes ?? []),
      LEGACY_JAVA.archetype,
    ];
  });

/** The world's generated applications. */
const SCALE_APPLICATIONS: readonly Application[] = generated.map(
  ({ application }) => application
);

/**
 * Applications generated for an archetype that can run, in generated order
 * (`ALSO_LEGACY_JAVA` stay with Java EE).
 */
const eligibleOf = (archetypeId: number): Application[] =>
  generated
    .filter(
      ({ application, eligible }) =>
        eligible && application.archetypes?.[0]?.id === archetypeId
    )
    .map(({ application }) => application);

// ------------------------------------------------------------------- skills

export const skill = (
  id: EntityId,
  name: string,
  loadPolicy: "skill" | "rule",
  description: string,
  content: string[],
  associations: HubSkillAssociation[]
): StoredSkill => ({
  id,
  name,
  description,
  sourceType: "inline",
  loadPolicy,
  associations,
  content: content.join("\n"),
  createTime: "2026-10-01T09:00:00Z",
  updateTime: "2026-11-15T09:00:00Z",
});

const onApplications = (
  match: (entry: (typeof generated)[number], index: number) => boolean
): HubSkillAssociation[] =>
  generated.filter(match).map(({ application }) => ({
    scope: "application",
    resource: { id: application.id, name: application.name },
  }));

const onTargetProfiles = (ids: number[]): HubSkillAssociation[] =>
  ARCHETYPES.flatMap(({ profiles = [] }) =>
    profiles
      .filter((profile) => ids.includes(profile.id))
      .map((profile) => ({
        scope: "targetProfile" as const,
        resource: { id: profile.id, name: profile.name },
      }))
  );

const SCALE_SKILLS: StoredSkill[] = [
  skill(
    "101",
    "PCI DSS cardholder data controls",
    "rule",
    "Controls every change to code that stores, processes or sends cardholder data must keep.",
    [
      "# PCI DSS cardholder data controls",
      "",
      "- Never log a full card number; mask all but the last four digits",
      "- Keep encryption at rest for every column that holds card data",
    ],
    onApplications(({ domain }) => PCI_DOMAINS.includes(domain))
  ),
  skill(
    "102",
    "Mainframe CICS integration patterns",
    "skill",
    "How legacy batch and scheduler applications call CICS transactions, and their replacements.",
    [
      "# Mainframe CICS integration patterns",
      "",
      "- Replace direct CTG calls with the integration gateway client",
      "- Keep COMMAREA layouts in the shared copybook module",
    ],
    [
      {
        scope: "archetype",
        resource: { id: 3, name: "Legacy Java Application" },
      },
    ]
  ),
  skill(
    "103",
    "Claims domain conventions",
    "skill",
    "Naming, auditing and data retention conventions of the claims domain.",
    [
      "# Claims domain conventions",
      "",
      "- Every state change of a claim writes an audit event",
      "- Claim documents follow the 7 year retention policy",
    ],
    onApplications(({ application }) => application.businessService?.id === 3)
  ),
  skill(
    "104",
    "Observability baseline",
    "rule",
    "Health endpoints, metrics and tracing every migrated service exposes.",
    [
      "# Observability baseline",
      "",
      "- Expose readiness and liveness endpoints",
      "- Export traces with OpenTelemetry",
    ],
    [
      {
        scope: "archetype",
        resource: { id: 2, name: "Spring Boot Application" },
      },
      { scope: "archetype", resource: { id: 5, name: "Node.js Service" } },
    ]
  ),
];

/** Attachments the world adds to fixture skills: skill id -> associations. */
const FIXTURE_SKILL_ASSOCIATIONS: Record<EntityId, HubSkillAssociation[]> = {
  // Corporate coding standards on every seventh application.
  "5": onApplications((_, index) => index % 7 === 0),
  // OpenShift deployment conventions on the first six added target
  // profiles.
  "7": onTargetProfiles([901, 902, 903, 904, 905, 906]),
  // Spring Boot 3 upgrade on the Spring Boot 3 target profile.
  "16": onTargetProfiles([902]),
};

// ------------------------------------------------------------------ install

let inventoryInstalled = false;

/** An Agent with no Model (no Gateway). */
const UNCONFIGURED_AGENT: Agent = {
  id: "90",
  name: "Mainframe Analyzer",
  description: "Analyzes COBOL programs for a Java rewrite.",
  model: { id: "", name: "" },
  capabilities: [],
  parameters: [],
  skills: [],
  prompt: "Analyze the COBOL programs and propose a Java module structure.",
};

/** An operator-managed Agent, as the controller's defaults ship one. */
const MANAGED_AGENT: Agent = {
  id: "91",
  name: "migration-plan-agent",
  description: "",
  model: { id: "", name: "" },
  capabilities: [],
  parameters: [],
  skills: [{ id: "14", name: "Incremental transformation workflow" }],
  skillCollections: [{ id: "1", name: "Java modernization foundation" }],
  prompt: "",
  operatorManaged: true,
};

/** The plan of `UNCONFIGURED_AGENT`, so a run of it has to name a Model. */
const MODELLESS_PLAN: StoredPlan = {
  id: "cobol-to-java",
  name: "COBOL to Java",
  description: "Rewrites COBOL batch programs as Java services.",
  stages: [
    {
      id: "analyze",
      name: "Analyze",
      agent: { id: "90", name: "Mainframe Analyzer" },
      instructions: "Analyze the programs and propose the Java modules.",
      requiresApproval: true,
      order: 1,
    },
  ],
};

/** Adds skills, Agents and plans to the agentic store as seeded entries. */
export const seedStore = (
  skills: StoredSkill[],
  agents: Agent[],
  plans: StoredPlan[]
) => {
  skills.forEach((added) => {
    db.skills.push(JSON.parse(JSON.stringify(added)));
    db.seeded.skills.add(added.id);
    db.counters.skills = Math.max(db.counters.skills, Number(added.id));
  });
  agents.forEach((added) => {
    db.agents.push(JSON.parse(JSON.stringify(added)));
    db.seeded.agents.add(added.id);
  });
  plans.forEach((added) => {
    db.plans.push(JSON.parse(JSON.stringify(added)));
    db.seeded.plans.add(added.id);
  });
};

/**
 * Adds the world's applications and target profiles to the inventory, and
 * its skills, attachments and target profile plan to the agentic store
 * (again after a store reset). Idempotent.
 */
export const installScaleWorld = () => {
  if (!inventoryInstalled) {
    inventoryInstalled = true;
    mockApplicationArray.push(...SCALE_APPLICATIONS);
    const archetypeIds = new Set(ARCHETYPES.map(({ archetype: { id } }) => id));
    archetypeIds.forEach((id) => {
      const archetype = mockArchetypes[id];
      archetype.applications = [
        ...(archetype.applications ?? []),
        ...SCALE_APPLICATIONS.filter((application) =>
          application.archetypes?.some((ref) => ref.id === id)
        ).map(({ id, name }) => ({ id, name })),
      ];
    });
    ARCHETYPES.forEach(({ archetype: { id }, profiles = [] }) => {
      const archetype = mockArchetypes[id];
      archetype.profiles = [...(archetype.profiles ?? []), ...profiles];
    });
  }
  if (db.skills.some(({ id }) => id === SCALE_SKILLS[0].id)) return;
  seedStore(
    SCALE_SKILLS,
    [UNCONFIGURED_AGENT, MANAGED_AGENT],
    [MODELLESS_PLAN]
  );
  Object.entries(FIXTURE_SKILL_ASSOCIATIONS).forEach(([id, associations]) => {
    db.skills
      .find((candidate) => candidate.id === id)
      ?.associations.push(...associations);
  });
  // 902 and 904 get no plan, to show target profiles without one.
  db.targetProfilePlans[903] = "net-lift-and-shift";
  // Java lift and shift on thirteen target profiles of three archetypes,
  // so its Target profiles tab has a second page.
  [901, 905, 906, ...LIFT_AND_SHIFT_ADDED].forEach((id) => {
    db.targetProfilePlans[id] = "java-lift-and-shift";
  });
};

if (isScaleWorld()) installScaleWorld();

// --------------------------------------------------------------- plan runs

/**
 * One application's place in a run: its stage (0-based) and its own run's
 * phase there (Succeeded: it passed every stage).
 */
export interface ApplicationState {
  stage: number;
  phase: RunStatus;
}

/** A seeded run of the world, as `execution.ts` generates it. */
interface ScaleRunSeed {
  template: PlanRunTemplate;
  minutesAgo: number;
  /** Each application's own state, by application id. */
  stateOf: (applicationId: number) => ApplicationState;
}

const run = (
  id: number,
  planId: EntityId,
  applications: Application[],
  minutesAgo: number,
  pattern: ApplicationState[]
): ScaleRunSeed => {
  const planName =
    mockMigrationPlans.find((plan) => plan.id === planId)?.name ?? planId;
  const states = new Map(
    applications.map(({ id }, index) => [id, pattern[index % pattern.length]])
  );
  return {
    template: {
      id: String(id),
      planId,
      planName,
      applications: applications.map(({ id, name }) => ({ id, name })),
      status: pattern[0].phase,
      targetBranch: "konveyor/migration-wave",
      startedAt: "",
      stageRuns: [],
    },
    minutesAgo,
    stateOf: (applicationId) => states.get(applicationId) ?? pattern[0],
  };
};

const at = (stage: number, phase: RunStatus): ApplicationState => ({
  stage,
  phase,
});

/** Start 52, 4 stages: each run where it is. */
const BIG_RUN_PATTERN: ApplicationState[] = [
  at(1, "Running"),
  at(0, "AwaitingApproval"),
  at(3, "Succeeded"),
  at(1, "Running"),
  at(1, "Failed"),
  at(0, "AwaitingApproval"),
  at(2, "Running"),
  at(0, "Running"),
  at(3, "AwaitingApproval"),
  at(1, "Running"),
  at(3, "Succeeded"),
  at(0, "AwaitingApproval"),
  at(1, "Running"),
  at(1, "Failed"),
  at(2, "Running"),
  at(0, "AwaitingApproval"),
  at(0, "Running"),
  at(1, "Running"),
  at(3, "Succeeded"),
  at(3, "AwaitingApproval"),
  at(0, "Failed"),
];

/**
 * Start 53, 4 stages, on every application: in each 20 runs, 10 running, 4
 * waiting, 2 succeeded, 2 failed and 2 not started yet.
 */
const WHOLE_PORTFOLIO_PATTERN: ApplicationState[] = [
  at(1, "Running"),
  at(0, "AwaitingApproval"),
  at(2, "Running"),
  at(0, "Running"),
  at(3, "Succeeded"),
  at(1, "Running"),
  at(1, "Failed"),
  at(2, "AwaitingApproval"),
  at(0, "Pending"),
  at(3, "Running"),
  at(1, "Running"),
  at(0, "AwaitingApproval"),
  at(2, "Running"),
  at(2, "Failed"),
  at(0, "Running"),
  at(3, "Succeeded"),
  at(1, "Running"),
  at(3, "AwaitingApproval"),
  at(0, "Pending"),
  at(2, "Running"),
];

/** Start 51, 3 stages: its runs ended, some failed. */
const FAILED_RUN_PATTERN: ApplicationState[] = [
  at(2, "Succeeded"),
  at(1, "Failed"),
  at(2, "Succeeded"),
  at(2, "Failed"),
  at(2, "Succeeded"),
  at(0, "Failed"),
];

const SMALL_RUN_PHASES: RunStatus[] = [
  "Succeeded",
  "Failed",
  "Running",
  "AwaitingApproval",
  "Pending",
  "Succeeded",
  "Running",
  "AwaitingApproval",
  "Failed",
];

/**
 * Start 55, 3 stages, canceled (`runCancel`) at its first and second
 * stages, then followed by others: older than start 53, so every
 * application keeps its later run as its latest.
 */
const CANCELED_RUN_PATTERN: ApplicationState[] = [
  at(1, "Canceled"),
  at(0, "Canceled"),
  at(1, "Canceled"),
];

/**
 * The newest small start, canceled, on one application: that
 * application's latest run reads Canceled.
 */
const CANCELED_SMALL_START = 50;

/**
 * The world's starts: 8 to 50 are small (1 to 3 applications, every phase),
 * 51 has failed runs, 52 is the big one, and 53 is on the whole portfolio but
 * Settlement Desktop API and older than all of those. 54 is
 * `ACTIVE_SHARED_REPOSITORY_RUN`. 55 is canceled and the oldest.
 */
export const scaleRunSeeds = (): ScaleRunSeed[] => {
  const javaEe = eligibleOf(1);
  const springBoot = eligibleOf(2);
  const legacyJava = eligibleOf(3);
  const pools: { apps: Application[]; planIds: EntityId[] }[] = [
    { apps: springBoot.slice(24, 32), planIds: ["spring-boot-to-quarkus"] },
    {
      apps: eligibleOf(4),
      planIds: ["net-framework-to-net-8", "net-lift-and-shift"],
    },
    { apps: eligibleOf(5), planIds: ["node-js-runtime-modernization"] },
    { apps: javaEe.slice(0, 45), planIds: ["java-ee-to-quarkus"] },
  ];
  const cursors = pools.map(() => 0);
  const small = Array.from({ length: 43 }, (_, r) => {
    const history = r < 12 && r % 4 === 3;
    const which = history ? 3 : r < 12 ? r % 4 : r % 3;
    const pool = pools[which];
    const size = history ? 3 : 1 + (r % 3);
    const apps = Array.from(
      { length: size },
      (_, i) => pool.apps[(cursors[which] + i) % pool.apps.length]
    );
    cursors[which] += size;
    const phase = history
      ? r === 3
        ? "Failed"
        : "Succeeded"
      : 8 + r === CANCELED_SMALL_START
        ? "Canceled"
        : SMALL_RUN_PHASES[r % SMALL_RUN_PHASES.length];
    return run(
      8 + r,
      pool.planIds[r % pool.planIds.length],
      apps,
      20 + (42 - r) * 23,
      [at(r % 3, phase)]
    );
  });
  return [
    ...small,
    run(
      51,
      "spring-boot-to-quarkus",
      springBoot.slice(0, 24),
      600,
      FAILED_RUN_PATTERN
    ),
    run(
      52,
      "java-lift-and-shift",
      [...javaEe.slice(0, 45), ...legacyJava.slice(0, 5)],
      240,
      BIG_RUN_PATTERN
    ),
    wholePortfolioRun(),
    ACTIVE_SHARED_REPOSITORY_RUN(),
    run(
      55,
      "spring-boot-to-quarkus",
      springBoot.slice(0, 6),
      2000,
      CANCELED_RUN_PATTERN
    ),
  ];
};

/**
 * Applications start 53 leaves out: Settlement Desktop API, in no archetype,
 * has never run, so the inventory shows Not configured in this world too.
 */
const NEVER_RUN_APPLICATION_IDS: readonly number[] = [16];

/**
 * Start 53 on the whole portfolio but `NEVER_RUN_APPLICATION_IDS`. Each
 * application keeps the state its place in the whole portfolio gives it, so
 * leaving one out moves no other run.
 */
const wholePortfolioRun = (): ScaleRunSeed => {
  const seed = run(
    53,
    "java-lift-and-shift",
    selectPortfolio(mockApplicationArray),
    1440,
    WHOLE_PORTFOLIO_PATTERN
  );
  return {
    ...seed,
    template: {
      ...seed.template,
      applications: seed.template.applications.filter(
        ({ id }) => !NEVER_RUN_APPLICATION_IDS.includes(id)
      ),
    },
  };
};

/** The application of start 54's run. */
const ACTIVE_SHARED_REPOSITORY_APPLICATIONS = SCALE_APPLICATIONS.filter(
  ({ name }) => name === "Claims Intake Workbench"
);

/**
 * A run active on Claims Intake Workbench (on the shared `claims-platform`
 * repository), pushing to the branch a start with target branch
 * `konveyor/claims-quarkus` gives that application on a shared repository
 * (`-<name>-<id>` after it): starting it again on that target branch
 * collides.
 */
const ACTIVE_SHARED_REPOSITORY_BRANCH = `konveyor/claims-quarkus-claims-intake-workbench-${ACTIVE_SHARED_REPOSITORY_APPLICATIONS[0]?.id}`;
const ACTIVE_SHARED_REPOSITORY_RUN = (): ScaleRunSeed => {
  const seed = run(
    54,
    "java-ee-to-quarkus",
    [...ACTIVE_SHARED_REPOSITORY_APPLICATIONS],
    45,
    [at(1, "Running")]
  );
  return {
    ...seed,
    template: {
      ...seed.template,
      targetBranch: ACTIVE_SHARED_REPOSITORY_BRANCH,
    },
  };
};
