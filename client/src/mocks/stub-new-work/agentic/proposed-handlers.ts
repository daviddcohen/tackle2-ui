/**
 * The proposed routes (`PROPOSED_AGENTIC_PATHS`), which no Hub serves yet:
 * the `agentic-proposed` group. They answer as the Hub answers its own
 * routes (`{ error }` bodies, see `crd/hub-resource.ts`), from the same
 * catalog and plan runs as the Hub routes, so a page reads one world.
 *
 * Against a real Hub (`MOCK=stub=agentic-proposed`) they fake only what is
 * missing: their data is the mock's, not the Hub's.
 */
import { DefaultBodyType, RestContext, RestHandler, rest } from "msw";

import type { EntityId } from "@app/agentic";
import { fromApplicationMigrations } from "@app/agentic/adapters/execution-inverse";
import { fromSkillAttachments } from "@app/agentic/adapters/inverse";
import type { StageDecisionRequest } from "@app/api/agentic/proposed";
import { PROPOSED_AGENTIC_PATHS as P } from "@app/api/rest/agentic/paths";

import * as catalog from "./catalog";
import { PROVIDER_KIND, found, providerStore } from "./crd/config-codec";
import { applicationMigrationsOf } from "./crd/execution-codec";
import {
  LOADING_DELAY_MS,
  type Req,
  type Res,
  UNAVAILABLE_MESSAGE,
  hubError,
  hubResourceHandlers,
  hubWrite,
  storeFailure,
  worldRead,
} from "./crd/hub-resource";
import { MockHttpError, db, findArchetype, isSeeded } from "./db";
import * as execution from "./execution";
import { availableModelsByProviderType } from "./fixtures";
import { getMockWorld } from "./mock-world";
import * as observability from "./observability";

const isInitial = () => getMockWorld().scenario === "initial";

/** The `initial` scenario hides seeded entities, as the lists do. */
const isVisible = (kind: "skills" | "providers" | "models", id: EntityId) =>
  !isInitial() || !isSeeded(kind, id);

const notFound = (resource: string, name: string) =>
  new MockHttpError(404, `${resource}.konveyor.io "${name}" not found`);

const readJson = async (req: Req): Promise<unknown> => {
  try {
    return await req.json();
  } catch {
    throw new MockHttpError(400, "invalid character in request body");
  }
};

/** A Hub entity id from the URL: 404 when it is not a number. */
const hubId = (req: Req, param: string, label: string): number => {
  const value = Number(req.params[param]);
  if (!Number.isInteger(value)) {
    throw new MockHttpError(404, `${label} "${req.params[param]}" not found.`);
  }
  return value;
};

/** The SkillCard `name`, visible in the current world, else 404. */
const visibleSkill = (name: string) => {
  const skill = found(() => catalog.getSkill(name));
  if (skill == null || !isVisible("skills", skill.id)) {
    throw notFound("skillcards", name);
  }
  return skill;
};

/**
 * `AttachedSkillsRequest` (`{ skills: [{ name }] }`) as the catalog takes
 * it (`{ skills: [{ id }] }`); the catalog checks the names.
 */
const attachedSkillIds = (body: unknown) => {
  const skills =
    body != null && typeof body === "object" && "skills" in body
      ? body.skills
      : undefined;
  if (!Array.isArray(skills)) {
    throw new MockHttpError(400, "skills must be a list.");
  }
  return {
    skills: skills.map((skill: unknown) => ({
      id:
        skill != null && typeof skill === "object" && "name" in skill
          ? skill.name
          : undefined,
    })),
  };
};

const skillVisibility = (id: EntityId) => isVisible("skills", id);

/**
 * A POST that only reads (it computes a preview and changes nothing): the
 * world applies as in `worldRead`. `initial` hides nothing here: the
 * preview is the resolution a saved plan's skills have.
 */
const worldQuery =
  (answer: (body: unknown) => DefaultBodyType) =>
  async (req: Req, res: Res, ctx: RestContext) => {
    const text = await req.text();
    return worldRead(() => {
      try {
        return answer(JSON.parse(text));
      } catch (error) {
        if (error instanceof SyntaxError) {
          throw new MockHttpError(400, "invalid character in request body");
        }
        throw error;
      }
    })(req, res, ctx);
  };

/** The world's check for a read that is not JSON: 503 or a delay. */
const worldOf = (res: Res, ctx: RestContext) => {
  const world = getMockWorld();
  return world.apiError
    ? { unavailable: hubError(res, ctx, 503, UNAVAILABLE_MESSAGE) }
    : { delay: world.loading ? [ctx.delay(LOADING_DELAY_MS)] : [] };
};

/**
 * A log slice as a response body. One that starts on a character boundary
 * is sent as its text, the same bytes once encoded (MSW's Node interceptor,
 * which Jest uses, sends a string body only); one that starts mid-character
 * as its raw bytes, which the browser's service worker sends as they are.
 */
const logBody = (bytes: Uint8Array): string | ArrayBuffer =>
  bytes.length === 0 || (bytes[0] & 0xc0) !== 0x80
    ? new TextDecoder().decode(bytes)
    : bytes.slice().buffer;

/** The `decision` of a `StageDecisionRequest`, else 400. */
const decisionOf = (body: unknown): StageDecisionRequest["decision"] => {
  const decision =
    body != null && typeof body === "object" && "decision" in body
      ? body.decision
      : undefined;
  if (decision !== "approve" && decision !== "reject") {
    throw new MockHttpError(400, 'decision must be "approve" or "reject".');
  }
  return decision;
};

const handlers: RestHandler[] = [
  // Providers and the models their endpoints offer (`providers`)
  rest.get(
    P.providerModels,
    worldRead((req) => {
      const name = String(req.params.name);
      if (!isVisible("providers", name)) throw notFound("providers", name);
      return catalog.getAvailableModels(name, availableModelsByProviderType);
    })
  ),
  ...hubResourceHandlers(P.providers, PROVIDER_KIND, providerStore, {
    proposed: true,
  }),

  // The organization default Gateway (`defaultModel`), a Hub setting. The
  // Hub seeds the key as an empty name, so the GET always answers and the
  // PUT never meets a missing key.
  rest.get(
    P.defaultGateway,
    worldRead(() => {
      const model = db.models.find(
        (candidate) => candidate.isOrganizationDefault
      );
      return model != null && isVisible("models", model.id) ? model.id : "";
    })
  ),
  // As the Hub's settings PUT, it stores any JSON value and checks nothing.
  // The mock keeps the default on the Gateway it names, so a value that
  // names no visible Gateway reads back as none, as it does in the UI.
  rest.put(
    P.defaultGateway,
    hubWrite(async (req) => {
      const name = await readJson(req);
      const named = db.models.some(({ id }) => id === name);
      if (typeof name === "string" && named && isVisible("models", name)) {
        catalog.setDefaultModel(name);
      } else {
        db.models.forEach((model) => {
          model.isOrganizationDefault = false;
        });
      }
      return { status: 204 };
    })
  ),

  // The migration plans that use a skill (`skillPlans`)
  rest.get(
    P.skillWorkflows,
    worldRead((req) => {
      const name = String(req.params.name);
      visibleSkill(name);
      return catalog.listSkillPlans(name, { hideSeeded: isInitial() });
    })
  ),

  // Skill attachments to archetypes, target profiles and applications
  // (`hubScopeSkills`)
  rest.get(
    P.skillAttachments,
    worldRead(() =>
      fromSkillAttachments(
        catalog.listSkills().filter((skill) => isVisible("skills", skill.id))
      )
    )
  ),
  rest.put(
    P.skillCardAttachments,
    hubWrite(async (req) => {
      const skill = visibleSkill(String(req.params.name));
      const body = await readJson(req);
      const attachments =
        body != null && typeof body === "object" && "attachments" in body
          ? body.attachments
          : undefined;
      if (!Array.isArray(attachments)) {
        throw new MockHttpError(400, "attachments must be a list.");
      }
      // The Agents keep the agent scope (their `spec.skillCards`).
      catalog.updateSkill(skill.id, {
        ...skill,
        associations: [
          ...(skill.associations ?? []).filter(
            ({ scope }) => scope === "agent"
          ),
          ...attachments,
        ],
      });
      return { status: 204 };
    })
  ),
  rest.put(
    P.archetypeSkills,
    hubWrite(async (req) => {
      catalog.updateArchetypeSkills(
        hubId(req, "id", "Archetype"),
        attachedSkillIds(await readJson(req)),
        skillVisibility
      );
      return { status: 204 };
    })
  ),
  rest.put(
    P.targetProfileSkills,
    hubWrite(async (req) => {
      catalog.updateTargetProfileSkills(
        hubId(req, "id", "Archetype"),
        hubId(req, "profile", "Target profile"),
        attachedSkillIds(await readJson(req)),
        skillVisibility
      );
      return { status: 204 };
    })
  ),
  rest.put(
    P.applicationSkills,
    hubWrite(async (req) => {
      catalog.updateApplicationSkills(
        hubId(req, "id", "Application"),
        attachedSkillIds(await readJson(req)),
        skillVisibility
      );
      return { status: 204 };
    })
  ),

  // The skills a draft workflow resolves to (`planSkillResolve`)
  rest.post(
    P.workflowSkillsResolve,
    worldQuery((body) => catalog.resolvePlanSkills(body))
  ),

  // Target profiles and the workflows they use (`targetProfilePlans`)
  rest.get(P.migrationPaths, worldRead(execution.listMigrationPaths)),
  rest.put(
    P.targetProfileWorkflow,
    hubWrite(async (req) => {
      const archetypeId = hubId(req, "id", "Archetype");
      const profileId = hubId(req, "profile", "Target profile");
      const body = await readJson(req);
      const name =
        body != null && typeof body === "object" && "name" in body
          ? body.name
          : undefined;
      if (typeof name !== "string" || name === "") {
        throw new MockHttpError(400, "name must be a workflow name.");
      }
      if (
        findArchetype(archetypeId) != null &&
        !(
          db.plans.some((plan) => plan.id === name) &&
          !(isInitial() && isSeeded("plans", name))
        )
      ) {
        throw notFound("agentworkflows", name);
      }
      catalog.assignPlanToTargetProfile(archetypeId, profileId, {
        planId: name,
      });
      return { status: 204 };
    })
  ),

  // A decision on one workflow run's stage that awaits one
  // (`stageApproval`). The mock keeps one stage state per plan run: a stage
  // waits on the run's first application only, and the other applications'
  // workflow runs read it Succeeded and hold in lock-step. So that workflow
  // run alone takes the decision, which moves the plan run on; on any other
  // the stage never waited, a 409. The same decision again is a 204. Its
  // 409 is the Hub's, kept as is.
  rest.post(P.stageDecision, async (req, res, ctx) => {
    try {
      const name = String(req.params.name);
      const stageId = String(req.params.stage);
      const runId = execution.runIdOfWorkflowRun(name);
      if (runId == null) throw notFound("agentworkflowruns", name);
      const decision = decisionOf(await readJson(req));
      const run = execution.getPlanRun(runId);
      const stage = run.stageRuns.find((sr) => sr.stageId === stageId);
      const deciding = execution.workflowRunNameOf(
        runId,
        run.applications[0]?.id,
        0
      );
      if (stage != null && name !== deciding) {
        throw new MockHttpError(
          409,
          `Stage "${stage.name}" is not awaiting approval.`
        );
      }
      execution.decideStage(runId, stageId, decision);
      return res(ctx.status(204));
    } catch (error) {
      if (error instanceof MockHttpError && error.status === 409) {
        return hubError(res, ctx, 409, error.message);
      }
      return storeFailure(res, ctx, error);
    }
  }),

  // The migration view of applications (`applicationMigrations`)
  rest.get(
    P.applicationMigrations,
    worldRead((req) => {
      const ids = (req.url.searchParams.get("application") ?? "")
        .split(",")
        .filter((value) => value.trim() !== "")
        .map(Number)
        .filter(Number.isInteger);
      const names = new Map(
        execution
          .portfolioApplications()
          .map(({ id, name }) => [id, name] as const)
      );
      return fromApplicationMigrations(applicationMigrationsOf(ids), names);
    })
  ),

  // One container's log of an agent run (`agentRunLogs`): the UTF-8 bytes
  // from the offset on, which may start mid-character.
  rest.get(P.agentRunLogs, async (req, res, ctx) => {
    const world = worldOf(res, ctx);
    if ("unavailable" in world) return world.unavailable;
    try {
      const reply = observability.getAgentRunLog(
        String(req.params.name),
        req.url.searchParams.get("container"),
        req.url.searchParams.get("offset")
      );
      return res(
        ...world.delay,
        ctx.status(200),
        ctx.set({
          "Content-Type": "text/plain; charset=utf-8",
          "X-Log-Source": reply.source,
        }),
        ctx.body(logBody(reply.bytes))
      );
    } catch (error) {
      return storeFailure(res, ctx, error);
    }
  }),

  // The recorded transcript of an agent run (`agentRunTranscript`), as
  // NDJSON with the recording status in headers
  rest.get(P.agentRunTranscript, async (req, res, ctx) => {
    const world = worldOf(res, ctx);
    if ("unavailable" in world) return world.unavailable;
    try {
      const reply = observability.getAgentRunTranscript(
        String(req.params.name),
        req.url.searchParams.get("offset")
      );
      return res(
        ...world.delay,
        ctx.status(reply.httpStatus),
        ctx.set({
          "Content-Type": "application/x-ndjson",
          "X-Transcript-Status": reply.status,
          ...(reply.skipReason != null
            ? { "X-Transcript-Skip-Reason": reply.skipReason }
            : {}),
        }),
        ctx.body(reply.ndjson)
      );
    } catch (error) {
      return storeFailure(res, ctx, error);
    }
  }),
];

export default handlers;
