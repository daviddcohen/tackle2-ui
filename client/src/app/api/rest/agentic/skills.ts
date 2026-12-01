import axios from "axios";

import {
  AgentSkillUse,
  EntityId,
  IdRef,
  SkillPlansResponse,
  SkillRequest,
  WithId,
} from "../../../agentic";
import {
  isOperatorManaged,
  toAgentSkillUse,
  toDisplayName,
  toSkill,
  toSkillCardSpec,
} from "../../../agentic/adapters";
import { capabilities } from "../../../agentic/capabilities";
import {
  toNewResourceName,
  toResourceName,
} from "../../../agentic/resource-names";
import {
  parseSkillFrontmatter,
  withSkillFrontmatter,
} from "../../../utils/skills";
import { RESOURCE_NAME_PATTERN } from "../../agentic/contract";
import type * as Crd from "../../agentic/contract";
import type {
  AttachedSkillsRequest,
  SkillAttachmentsRequest,
  SkillWorkflows,
} from "../../agentic/proposed";
import * as hub from "../agent-runs";

import { FieldPaths, assertAllExist, hubCall } from "./errors";
import {
  joinedList,
  readAgents,
  readAllAgents,
  readSkillAttachments,
  readSkillCards,
} from "./lists";
import { PROPOSED_AGENTIC_PATHS as P, pathOf } from "./paths";

// ---------------------------------------------------------------------------
// Skills: SkillCards at `/hub/agentic/skills[/:name]`. The `agent`-scope
// associations are the reverse of `Agent.spec.skillCards`; the archetype,
// target profile and application scopes are the proposed skill attachments
// (`hubScopeSkills`).
// ---------------------------------------------------------------------------

const SKILL_FIELDS: FieldPaths = {
  "spec.displayName": "name",
  "spec.description": "description",
  "spec.inline": "content",
  "spec.source": "repoUrl",
  "spec.ref": "repoBranch",
  "spec.subPath": "repoPath",
  "spec.image": "imageRef",
  "spec.type": "loadPolicy",
};

/**
 * What a Skill read joins: Agents, and Hub-scope attachments when served.
 * When either cannot be read, neither is used: partial associations would
 * read as a Skill used by fewer entities than it is.
 */
const skillJoins = async () => {
  const hubScopes = capabilities.hubScopeSkills;
  const [agents, attachments] = await Promise.all([
    joinedList(readAgents),
    hubScopes ? joinedList(readSkillAttachments) : Promise.resolve(undefined),
  ]);
  return agents == null || (hubScopes && attachments == null)
    ? ([undefined, undefined] as const)
    : ([agents, attachments] as const);
};

export const getSkills = async () => {
  const [cards, [agents, attachments]] = await Promise.all([
    hubCall(readSkillCards),
    skillJoins(),
  ]);
  return cards.map((card) => toSkill(card, agents, attachments));
};

export const getSkillById = async (skillId: EntityId) => {
  const [card, [agents, attachments]] = await Promise.all([
    hubCall(() => hub.getSkillCard(skillId)),
    skillJoins(),
  ]);
  return toSkill(card, agents, attachments);
};

/**
 * The skills and skill collections every Agent on the Hub names, managed or
 * not (the list is read unfiltered): the delete checks and the edit warnings
 * of skills and collections. The Hub deletes a SkillCard or SkillCollection
 * an Agent still names, and that Agent then stops being Ready.
 */
export const getAgentSkillUses = async (): Promise<AgentSkillUse[]> =>
  (await hubCall(readAllAgents)).map(toAgentSkillUse);

/**
 * The migration plans whose resolved skills include the Skill, with its
 * sources and whether each plan excludes it (`skillPlans`, proposed).
 */
export const getSkillPlans = (skillId: EntityId): Promise<SkillPlansResponse> =>
  hubCall(() =>
    axios
      .get<SkillWorkflows>(pathOf(P.skillWorkflows, { name: skillId }))
      .then(({ data }) => data)
  );

/**
 * The card's resource name: the SKILL.md frontmatter `name` of inline content
 * when it is a valid resource name (so card and skill share a name), else the
 * display name slugged. `fields` places an AlreadyExists on the request field
 * the name came from.
 */
const newSkillCardName = (
  request: SkillRequest
): { name: string; fields: FieldPaths } => {
  if (request.sourceType === "inline" && request.content != null) {
    const parsed = parseSkillFrontmatter(request.content);
    const name = parsed.ok ? parsed.frontmatter.name : undefined;
    if (name != null && RESOURCE_NAME_PATTERN.test(name)) {
      return {
        name,
        fields: { ...SKILL_FIELDS, "metadata.name": "content" },
      };
    }
  }
  return { name: toNewResourceName(request.name), fields: SKILL_FIELDS };
};

/**
 * The request with inline content the controller accepts: content without
 * a SKILL.md frontmatter block gets one, named after the card and described
 * with the skill's description (else its name). The controller refuses
 * inline content without one, and the card never becomes Ready.
 */
const withInlineFrontmatter = (
  request: SkillRequest,
  cardName: string
): SkillRequest =>
  request.sourceType === "inline" && request.content != null
    ? {
        ...request,
        content: withSkillFrontmatter(request.content, {
          name: toResourceName(cardName),
          description: request.description.trim() || request.name,
        }),
      }
    : request;

/**
 * The associations of a request by where they are stored, checked before
 * any write: Hub-scope ones need `hubScopeSkills`, so without it they are
 * refused rather than silently dropped.
 */
const splitAssociations = (associations: SkillRequest["associations"]) => {
  if (associations == null) return undefined;
  const agents = associations.flatMap((association) =>
    association.scope === "agent" ? [association.resource.id] : []
  );
  const attachments: SkillAttachmentsRequest["attachments"] =
    associations.flatMap((association) =>
      association.scope === "agent"
        ? []
        : [
            {
              scope: association.scope,
              resource: { id: association.resource.id },
            },
          ]
    );
  if (attachments.length > 0 && !capabilities.hubScopeSkills) {
    throw new Error(
      "Archetype, target profile and application skills are not available on this Hub."
    );
  }
  return { agents: new Set(agents), attachments };
};

type Associations = ReturnType<typeof splitAssociations>;

/**
 * The Agent writes that give the card the request's `agent`-scope
 * associations: one spec per Agent whose `spec.skillCards` changes. A new
 * card (`isNew`) only joins the Agents selected: an Agent that already
 * names it holds a reference from before this skill (to a deleted card, or
 * to the one the POST will find already exists). Checked before any write,
 * the card's included: an unknown Agent and operator-managed Agents (the
 * operator reverts their spec) are refused.
 */
const agentWrites = async (
  cardName: string,
  split: Associations,
  isNew: boolean
) => {
  if (split == null) return [];
  const agents = await hubCall(hub.getAgents);
  assertAllExist(
    split.agents,
    agents.map(({ metadata }) => metadata.name ?? ""),
    "Agents"
  );
  return agents.flatMap((agent) => {
    const name = agent.metadata.name ?? "";
    const cards = agent.spec.skillCards ?? [];
    const has = cards.some(({ ref }) => ref === cardName);
    const wanted = split.agents.has(name);
    if (has === wanted || (isNew && !wanted)) return [];
    if (isOperatorManaged(agent)) {
      throw new Error(
        `${toDisplayName(agent.metadata, agent.spec)} is managed by Konveyor and cannot be changed here.`
      );
    }
    const skillCards: Crd.AgentResourceSpec["skillCards"] = has
      ? cards.filter(({ ref }) => ref !== cardName)
      : [...cards, { ref: cardName }];
    return [{ name, spec: { ...agent.spec, skillCards } }];
  });
};

/**
 * Writes the associations of a Skill. `agent` scope: the `agentWrites`,
 * one PUT per Agent (not atomic, last write wins). Hub scopes: one PUT of
 * the skill's attachments, while `hubScopeSkills` is on.
 */
const writeAssociations = async (
  cardName: string,
  split: Associations,
  writes: Awaited<ReturnType<typeof agentWrites>>
) => {
  if (split == null) return;
  for (const { name, spec } of writes) {
    await hubCall(() => hub.updateAgent(name, spec));
  }
  if (capabilities.hubScopeSkills) {
    const body: SkillAttachmentsRequest = { attachments: split.attachments };
    await hubCall(() =>
      axios.put<void>(pathOf(P.skillCardAttachments, { name: cardName }), body)
    );
  }
};

export const createSkill = async (request: SkillRequest) => {
  const split = splitAssociations(request.associations);
  const { name, fields } = newSkillCardName(request);
  const writes = await agentWrites(name, split, true);
  const card = await hubCall(
    () =>
      hub.createSkillCard(
        name,
        toSkillCardSpec(withInlineFrontmatter(request, name))
      ),
    fields
  );
  await writeAssociations(name, split, writes);
  return toSkill(card);
};

/**
 * Replaces the card's spec over its current one (fields the form does not
 * edit are kept), then writes the associations the request carries.
 */
export const updateSkill = async ({
  id: skillId,
  ...request
}: WithId<SkillRequest>) => {
  const split = splitAssociations(request.associations);
  const current = await hubCall(() => hub.getSkillCard(skillId));
  const writes = await agentWrites(skillId, split, false);
  await hubCall(
    () =>
      hub.updateSkillCard(
        skillId,
        toSkillCardSpec(withInlineFrontmatter(request, skillId), current.spec)
      ),
    SKILL_FIELDS
  );
  await writeAssociations(skillId, split, writes);
};

export const deleteSkill = (skillId: EntityId) =>
  hubCall(() => hub.deleteSkillCard(skillId));

// ---------------------------------------------------------------------------
// Skill attachments edited from the Hub entity (`hubScopeSkills`, proposed).
// Each PUT replaces the set and answers 204; the next `getSkills` shows it
// in `associations`.
// ---------------------------------------------------------------------------

const attachedSkills = (skills: IdRef[]): AttachedSkillsRequest => ({
  skills: skills.map(({ id }) => ({ name: id })),
});

export const updateArchetypeSkills = ({
  archetypeId,
  skills,
}: {
  archetypeId: number;
  skills: IdRef[];
}) =>
  hubCall(() =>
    axios
      .put<void>(
        pathOf(P.archetypeSkills, { id: archetypeId }),
        attachedSkills(skills)
      )
      .then(() => undefined)
  );

export const updateTargetProfileSkills = ({
  archetypeId,
  targetProfileId,
  skills,
}: {
  archetypeId: number;
  targetProfileId: number;
  skills: IdRef[];
}) =>
  hubCall(() =>
    axios
      .put<void>(
        pathOf(P.targetProfileSkills, {
          id: archetypeId,
          profile: targetProfileId,
        }),
        attachedSkills(skills)
      )
      .then(() => undefined)
  );

export const updateApplicationSkills = ({
  applicationId,
  skills,
}: {
  applicationId: number;
  skills: IdRef[];
}) =>
  hubCall(() =>
    axios
      .put<void>(
        pathOf(P.applicationSkills, { id: applicationId }),
        attachedSkills(skills)
      )
      .then(() => undefined)
  );
