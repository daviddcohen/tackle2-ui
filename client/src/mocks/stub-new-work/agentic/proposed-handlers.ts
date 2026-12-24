/**
 * The proposed routes (`PROPOSED_AGENTIC_PATHS`), which no Hub serves yet:
 * the `agentic-proposed` group. They answer as the Hub answers its own
 * routes (`{ error }` bodies, see `crd/hub-resource.ts`), from the same
 * catalog and plan runs as the Hub routes, so a page reads one world.
 *
 * Against a real Hub (`MOCK=stub=agentic-proposed`) they fake only what is
 * missing: their data is the mock's, not the Hub's.
 */
import type { JsonBodyType } from "msw";
import { type HttpHandler, HttpResponse, http } from "msw/http";
import { delay } from "msw/utils/delay";

import type { EntityId } from "@app/agentic";
import type { StageDecisionRequest } from "@app/api/agentic/proposed";
import { PROPOSED_AGENTIC_PATHS as P } from "@app/api/rest/agentic/paths";

import * as catalog from "./catalog";
import { PROVIDER_KIND, found, providerStore } from "./crd/config-codec";
import { applicationMigrationsOf } from "./crd/execution-codec";
import { fromApplicationMigrations } from "./crd/execution-inverse";
import {
  LOADING_DELAY_MS,
  type Req,
  UNAVAILABLE_MESSAGE,
  hubError,
  hubResourceHandlers,
  hubWrite,
  storeFailure,
  worldRead,
} from "./crd/hub-resource";
import { fromSkillAttachments } from "./crd/inverse";
import { MockHttpError, db, findArchetype, isSeeded } from "./db";
import * as execution from "./execution";
import {
  availableModelsByEndpoint,
  availableModelsByProviderType,
} from "./fixtures";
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
    return await req.request.json();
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
  (answer: (body: unknown) => JsonBodyType) => async (req: Req) => {
    const text = await req.request.text();
    return worldRead(() => {
      try {
        return answer(JSON.parse(text));
      } catch (error) {
        if (error instanceof SyntaxError) {
          throw new MockHttpError(400, "invalid character in request body");
        }
        throw error;
      }
    })(req);
  };

/**
 * A read that is not JSON with the mock world applied, as in `worldRead`:
 * `answer` returns the response, or throws `MockHttpError`.
 */
const worldResponse =
  (answer: (req: Req) => Response) =>
  async (req: Req): Promise<Response> => {
    const world = getMockWorld();
    if (world.apiError) return hubError(503, UNAVAILABLE_MESSAGE);
    try {
      const response = answer(req);
      if (world.loading) await delay(LOADING_DELAY_MS);
      return response;
    } catch (error) {
      return storeFailure(error);
    }
  };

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

const handlers: HttpHandler[] = [
  // Providers and the models their endpoints offer (`providers`)
  http.get(
    P.providerModels,
    worldRead((req) => {
      const name = String(req.params.name);
      if (!isVisible("providers", name)) throw notFound("providers", name);
      return catalog.getAvailableModels(
        name,
        availableModelsByEndpoint,
        availableModelsByProviderType
      );
    })
  ),
  ...hubResourceHandlers(P.providers, PROVIDER_KIND, providerStore, {
    proposed: true,
  }),

  // The organization default Gateway (`defaultModel`), proposed as a Hub
  // setting that always exists and is empty when none is set, so the GET
  // always answers.
  http.get(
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
  http.put(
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
  http.get(
    P.skillWorkflows,
    worldRead((req) => {
      const name = String(req.params.name);
      visibleSkill(name);
      return catalog.listSkillPlans(name, { hideSeeded: isInitial() });
    })
  ),

  // Skill attachments to archetypes, target profiles and applications
  // (`hubScopeSkills`)
  http.get(
    P.skillAttachments,
    worldRead(() =>
      fromSkillAttachments(
        catalog.listSkills().filter((skill) => isVisible("skills", skill.id))
      )
    )
  ),
  http.patch(
    P.skillCardAttachments,
    hubWrite(async (req) => {
      const skill = visibleSkill(String(req.params.name));
      catalog.patchSkillAttachments(skill.id, await readJson(req));
      return { status: 204 };
    })
  ),
  http.put(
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
  http.put(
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
  http.put(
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
  http.post(
    P.workflowSkillsResolve,
    worldQuery((body) => catalog.resolvePlanSkills(body))
  ),

  // Target profiles and the workflows they use (`targetProfilePlans`)
  http.get(P.migrationPaths, worldRead(execution.listMigrationPaths)),
  http.put(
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
  http.delete(
    P.targetProfileWorkflow,
    hubWrite(async (req) => {
      const name = new URL(req.request.url).searchParams.get("name");
      if (!name) throw new MockHttpError(400, "name must be a workflow name.");
      catalog.unassignPlanFromTargetProfile(
        hubId(req, "id", "Archetype"),
        hubId(req, "profile", "Target profile"),
        name
      );
      return { status: 204 };
    })
  ),

  // A decision on a stage that awaits one (`stageApproval`). One that the
  // stage does not take is a 409, which `storeFailure` would answer as a 500.
  http.post(P.stageDecision, async (req) => {
    try {
      const name = String(req.params.name);
      if (!execution.hasRun(name)) {
        throw notFound("agentworkflowruns", name);
      }
      const decision = decisionOf(await readJson(req));
      execution.decideWorkflowRun(name, String(req.params.stage), decision);
      return new HttpResponse(null, { status: 204 });
    } catch (error) {
      if (error instanceof MockHttpError && error.status === 409) {
        return hubError(409, error.message);
      }
      return storeFailure(error);
    }
  }),

  // Cancel one workflow run (`runCancel`): 202, and the run ends Canceled;
  // a run that has ended stays as it is (202); 404 for an unknown run.
  http.put(P.workflowRunCancel, (req) => {
    try {
      execution.cancelWorkflowRun(String(req.params.name));
      return new HttpResponse(null, { status: 202 });
    } catch (error) {
      return storeFailure(error);
    }
  }),

  // The migration view of applications (`applicationMigrations`): those
  // asked for, every application without `application`.
  http.get(
    P.applicationMigrations,
    worldRead((req) => {
      const asked = new URL(req.request.url).searchParams.get("application");
      const applications = execution.portfolioApplications();
      const ids =
        asked == null
          ? applications.map(({ id }) => id)
          : asked
              .split(",")
              .filter((value) => value.trim() !== "")
              .map(Number)
              .filter(Number.isInteger);
      const names = new Map(
        applications.map(({ id, name }) => [id, name] as const)
      );
      return fromApplicationMigrations(applicationMigrationsOf(ids), names);
    })
  ),

  // One container's log of an agent run (`agentRunLogs`): the UTF-8 bytes
  // from the offset on, which may start mid-character, or from a line on.
  http.get(
    P.agentRunLogs,
    worldResponse(({ request, params }) => {
      const { searchParams } = new URL(request.url);
      const reply = observability.getAgentRunLog(
        String(params.name),
        searchParams.get("container"),
        searchParams.get("offset"),
        searchParams.get("line")
      );
      return new HttpResponse(reply.bytes.slice().buffer, {
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "X-Log-Source": reply.source,
          "X-Log-Lines": String(reply.lines),
        },
      });
    })
  ),

  // The recorded transcript of an agent run (`agentRunTranscript`), as
  // NDJSON with the recording status in headers
  http.get(
    P.agentRunTranscript,
    worldResponse(({ request, params }) => {
      const reply = observability.getAgentRunTranscript(
        String(params.name),
        new URL(request.url).searchParams.get("offset")
      );
      return new HttpResponse(reply.ndjson, {
        status: reply.httpStatus,
        headers: {
          "Content-Type": "application/x-ndjson",
          "X-Transcript-Status": reply.status,
          ...(reply.skipReason != null
            ? { "X-Transcript-Skip-Reason": reply.skipReason }
            : {}),
        },
      });
    })
  ),
];

export default handlers;
