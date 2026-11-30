/**
 * Where each write is sent and how its payload is read back. The only part
 * of the writes that knows paths, methods, bodies and status codes.
 */
import type { RestRequest } from "msw";

import type {
  Agent,
  AgentRequest,
  AgentTestRun,
  AgentTestRunRequest,
  ApplicationMigrationView,
  EntityId,
  MigrationPlan,
  MigrationPlanRequest,
  ModelProjection,
  ModelRequest,
  PlanRun,
  Provider,
  ProviderRequest,
  Skill,
  SkillCollection,
  SkillCollectionRequest,
  SkillRequest,
  StartApplicationMigrationsRequest,
  StartApplicationMigrationsResponse,
  WithId,
} from "@app/agentic";
import {
  AGENTIC_ENDPOINTS as E,
  type approveStageRun,
  type assignPlanToTargetProfile,
  type resolveApplicationMigrationRequest,
  type updateApplicationSkills,
  type updateArchetypeSkills,
  type updateSkillCollectionAgents,
  type updateSkillCollectionMemberships,
  type updateTargetProfileSkills,
} from "@app/api/rest/agentic";

import type { Method } from "./replies";

/** One operation: the payload the app passes to the API, and the answer. */
export interface Write<Payload, Response = void> {
  payload: Payload;
  response: Response;
}

type Payload<F extends (...args: never[]) => unknown> = Parameters<F>[0];

/**
 * Each write group's operations. Operations marked "Hub: several requests"
 * are one request here and several on the Hub: see "Transport changes" in
 * `index.ts`.
 */
export interface AgenticWrites {
  skills: {
    create: Write<SkillRequest, Skill>;
    update: Write<WithId<SkillRequest>>;
    delete: Write<EntityId>;
    /** Hub: several requests (one per changed SkillCollection). */
    setCollections: Write<Payload<typeof updateSkillCollectionMemberships>>;
  };
  skillCollections: {
    create: Write<SkillCollectionRequest, SkillCollection>;
    update: Write<WithId<SkillCollectionRequest>>;
    delete: Write<EntityId>;
    /** Hub: several requests (one per changed Agent). */
    setAgents: Write<Payload<typeof updateSkillCollectionAgents>>;
  };
  /** Skills attached to an archetype, a target profile or an application. */
  skillAssociations: {
    archetype: Write<Payload<typeof updateArchetypeSkills>>;
    targetProfile: Write<Payload<typeof updateTargetProfileSkills>>;
    application: Write<Payload<typeof updateApplicationSkills>>;
  };
  models: {
    create: Write<ModelRequest, ModelProjection>;
    update: Write<WithId<ModelRequest>>;
    delete: Write<EntityId>;
    setDefault: Write<EntityId, ModelProjection>;
  };
  providers: {
    create: Write<ProviderRequest, Provider>;
    update: Write<WithId<ProviderRequest>>;
    delete: Write<EntityId>;
  };
  agents: {
    create: Write<AgentRequest, Agent>;
    update: Write<WithId<AgentRequest>>;
    delete: Write<EntityId>;
  };
  agentTestRuns: { start: Write<AgentTestRunRequest, AgentTestRun> };
  plans: {
    create: Write<MigrationPlanRequest, MigrationPlan>;
    update: Write<WithId<MigrationPlanRequest>>;
    delete: Write<EntityId>;
    /** The plan a target profile uses. */
    assign: Write<Payload<typeof assignPlanToTargetProfile>>;
  };
  planRuns: {
    approve: Write<Payload<typeof approveStageRun>, PlanRun | void>;
  };
  applicationMigrations: {
    /** Hub: several requests (one workflow run per application). */
    start: Write<
      StartApplicationMigrationsRequest,
      StartApplicationMigrationsResponse
    >;
    decide: Write<
      Payload<typeof resolveApplicationMigrationRequest>,
      ApplicationMigrationView | void
    >;
  };
}

export type AgenticWriteGroup = keyof AgenticWrites;

export type PayloadOf<W> = W extends Write<infer P, unknown> ? P : never;
export type ResponseOf<W> = W extends Write<unknown, infer R> ? R : never;

/** One write endpoint: where it is, how its payload is read, its default. */
export interface WriteRoute<Payload, Response> {
  method: Exclude<Method, "get">;
  path: string;
  payload: (req: RestRequest) => Promise<Payload>;
  /** The success status of a reply with a body; one without answers 204. */
  status: number;
  /**
   * The default reply. Method syntax, so a route of any operation can be
   * served as a route of all.
   */
  reply(payload: Payload, count: number): Response;
}

export type WriteRoutes = {
  [Group in AgenticWriteGroup]: {
    [Op in keyof AgenticWrites[Group]]: WriteRoute<
      PayloadOf<AgenticWrites[Group][Op]>,
      ResponseOf<AgenticWrites[Group][Op]>
    >;
  };
};

const noContent = () => undefined;

/**
 * The echo of a create: the request with an id (`created-1`, ...). It stands
 * for the created resource; a test that reads more of it gives a reply.
 */
const created = <Created>(payload: object, count: number) =>
  ({ id: `created-${count}`, ...payload }) as unknown as Created;

/** Create, update and delete of a collection. */
const crudRoutes = <Request extends object, Created>(path: string) => ({
  create: {
    method: "post",
    path,
    payload: (req) => req.json<Request>(),
    status: 201,
    reply: created<Created>,
  } satisfies WriteRoute<Request, Created>,
  update: {
    method: "put",
    path: `${path}/:id`,
    payload: async (req) => ({
      id: String(req.params.id),
      ...(await req.json<Request>()),
    }),
    status: 204,
    reply: noContent,
  } satisfies WriteRoute<WithId<Request>, void>,
  delete: {
    method: "delete",
    path: `${path}/:id`,
    payload: async (req) => String(req.params.id),
    status: 204,
    reply: noContent,
  } satisfies WriteRoute<EntityId, void>,
});

export const writeRoutes: WriteRoutes = {
  skills: {
    ...crudRoutes<SkillRequest, Skill>(E.skills),
    setCollections: {
      method: "put",
      path: `${E.skills}/:id/collections`,
      payload: async (req) => ({
        skillId: String(req.params.id),
        ...(await req.json<{ collections: { id: EntityId }[] }>()),
      }),
      status: 204,
      reply: noContent,
    },
  },
  skillCollections: {
    ...crudRoutes<SkillCollectionRequest, SkillCollection>(E.skillCollections),
    setAgents: {
      method: "put",
      path: `${E.skillCollections}/:id/agents`,
      payload: async (req) => ({
        collectionId: String(req.params.id),
        ...(await req.json<{ agents: { id: EntityId }[] }>()),
      }),
      status: 204,
      reply: noContent,
    },
  },
  skillAssociations: {
    archetype: {
      method: "put",
      path: `${E.archetypes}/:archetypeId/skills`,
      payload: async (req) => ({
        archetypeId: Number(req.params.archetypeId),
        ...(await req.json<{ skills: { id: EntityId }[] }>()),
      }),
      status: 204,
      reply: noContent,
    },
    targetProfile: {
      method: "put",
      path: `${E.archetypes}/:archetypeId/target-profiles/:targetProfileId/skills`,
      payload: async (req) => ({
        archetypeId: Number(req.params.archetypeId),
        targetProfileId: Number(req.params.targetProfileId),
        ...(await req.json<{ skills: { id: EntityId }[] }>()),
      }),
      status: 204,
      reply: noContent,
    },
    application: {
      method: "put",
      path: `${E.applications}/:applicationId/skills`,
      payload: async (req) => ({
        applicationId: Number(req.params.applicationId),
        ...(await req.json<{ skills: { id: EntityId }[] }>()),
      }),
      status: 204,
      reply: noContent,
    },
  },
  models: {
    ...crudRoutes<ModelRequest, ModelProjection>(E.models),
    setDefault: {
      method: "put",
      path: `${E.models}/:id/default`,
      payload: async (req) => String(req.params.id),
      status: 200,
      // The model, now the default. A test that reads more of it gives a
      // reply.
      reply: (id) =>
        ({ id, isOrganizationDefault: true }) as unknown as ModelProjection,
    },
  },
  providers: crudRoutes<ProviderRequest, Provider>(E.providers),
  agents: crudRoutes<AgentRequest, Agent>(E.agents),
  agentTestRuns: {
    start: {
      method: "post",
      path: E.agentRuns,
      payload: (req) => req.json<AgentTestRunRequest>(),
      status: 201,
      reply: created<AgentTestRun>,
    },
  },
  plans: {
    ...crudRoutes<MigrationPlanRequest, MigrationPlan>(E.plans),
    assign: {
      method: "put",
      path: `${E.archetypes}/:archetypeId/target-profiles/:targetProfileId/plan`,
      payload: async (req) => ({
        archetypeId: Number(req.params.archetypeId),
        targetProfileId: Number(req.params.targetProfileId),
        ...(await req.json<{ planId: EntityId }>()),
      }),
      status: 204,
      reply: noContent,
    },
  },
  planRuns: {
    approve: {
      method: "post",
      path: `${E.planRuns}/:runId/stages/:stageId/approve`,
      payload: async (req) => ({
        runId: String(req.params.runId),
        stageId: String(req.params.stageId),
      }),
      status: 200,
      reply: noContent,
    },
  },
  applicationMigrations: {
    start: {
      method: "post",
      path: E.applicationMigrations,
      payload: (req) => req.json<StartApplicationMigrationsRequest>(),
      status: 202,
      reply: () => ({ planRuns: [] }),
    },
    decide: {
      method: "post",
      path: `${E.applicationMigrations}/:applicationId/requests/current`,
      payload: async (req) => ({
        applicationId: Number(req.params.applicationId),
        ...(await req.json<{ decision: "approve" | "reject" }>()),
      }),
      status: 200,
      reply: noContent,
    },
  },
};
