/**
 * The proposed configuration routes (`PROPOSED_AGENTIC_PATHS`), which no
 * Hub serves yet: the `agentic-proposed` group. They answer as the Hub
 * answers its own routes (`{ error }` bodies, see `crd/hub-resource.ts`),
 * from the same catalog as the Hub routes, so a page reads one world.
 *
 * Against a real Hub (`MOCK=stub=agentic-proposed`) they fake only what is
 * missing: their data is the mock's, not the Hub's.
 */
import { RestHandler, rest } from "msw";

import type { EntityId } from "@app/agentic";
import { fromSkillAttachments } from "@app/agentic/adapters/inverse";
import { PROPOSED_AGENTIC_PATHS as P } from "@app/api/rest/agentic/paths";

import * as catalog from "./catalog";
import { PROVIDER_KIND, found, providerStore } from "./crd/config-codec";
import {
  type Req,
  hubResourceHandlers,
  hubWrite,
  worldRead,
} from "./crd/hub-resource";
import { MockHttpError, db, isSeeded } from "./db";
import { availableModelsByProviderType } from "./fixtures";
import { getMockWorld } from "./mock-world";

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

  // The organization default Gateway (`defaultModel`), a Hub setting: the
  // Hub seeds its settings, so an unset one reads as an empty name.
  rest.get(
    P.defaultGateway,
    worldRead(() => {
      const model = db.models.find(
        (candidate) => candidate.isOrganizationDefault
      );
      return model != null && isVisible("models", model.id) ? model.id : "";
    })
  ),
  rest.put(
    P.defaultGateway,
    hubWrite(async (req) => {
      const name = await readJson(req);
      if (typeof name !== "string") {
        throw new MockHttpError(400, "The setting must be a Gateway name.");
      }
      if (!isVisible("models", name)) throw notFound("gateways", name);
      catalog.setDefaultModel(name);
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
];

export default handlers;
