import axios from "axios";

import {
  EntityId,
  IdRef,
  SkillPlansResponse,
  SkillRequest,
  WithId,
} from "../../../agentic";
import {
  editableContent,
  toSkill,
  toSkillCardSpec,
  toSkillPlans,
} from "../../../agentic/adapters";
import { capabilities } from "../../../agentic/capabilities";
import {
  toNewResourceName,
  toResourceName,
} from "../../../agentic/resource-names";
import {
  frontmatterResourceName,
  withSkillFrontmatter,
} from "../../../utils/skills";
import type {
  AttachedSkillsRequest,
  SkillWorkflows,
} from "../../agentic/proposed";
import * as hub from "../agent-runs";

import {
  joinedList,
  readAgents,
  readSkillAttachments,
  readSkillCards,
} from "./lists";
import { PROPOSED_AGENTIC_PATHS as P, pathOf } from "./paths";

/**
 * Both or neither: with one missing, a skill would read as used by fewer than
 * it is.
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
    readSkillCards(),
    skillJoins(),
  ]);
  return cards.map((card) => toSkill(card, agents, attachments));
};

export const getSkillById = async (skillId: EntityId) => {
  const [card, [agents, attachments]] = await Promise.all([
    hub.getSkillCard(skillId),
    skillJoins(),
  ]);
  return toSkill(card, agents, attachments);
};

export const getSkillPlans = (skillId: EntityId): Promise<SkillPlansResponse> =>
  axios
    .get<SkillWorkflows>(pathOf(P.skillWorkflows, { name: skillId }))
    .then(({ data }) => toSkillPlans(data));

/** A card takes the name in its SKILL.md when that is a valid resource name. */
const newSkillCardName = ({ sourceType, content, name }: SkillRequest) =>
  (sourceType === "inline" && content != null
    ? frontmatterResourceName(content)
    : undefined) ?? toNewResourceName(name);

/**
 * The controller refuses inline content without frontmatter, and the card never
 * becomes Ready.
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

export const createSkill = async (request: SkillRequest) => {
  const name = newSkillCardName(request);
  const card = await hub.createSkillCard(
    name,
    toSkillCardSpec(withInlineFrontmatter(request, name))
  );
  return toSkill(card);
};

/** Over the card as it is now, so what another user saved meanwhile stays. */
export const updateSkill = async ({
  id: skillId,
  ...changes
}: WithId<Partial<SkillRequest>>) => {
  const current = await hub.getSkillCard(skillId);
  const skill = toSkill(current);
  const request: SkillRequest = {
    ...skill,
    content: editableContent(skill).trim(),
    ...changes,
  };
  await hub.updateSkillCard(
    skillId,
    toSkillCardSpec(withInlineFrontmatter(request, skillId), current.spec)
  );
};

export const deleteSkill = (skillId: EntityId) => hub.deleteSkillCard(skillId);

const putSkills = (path: string, skills: IdRef[]) =>
  axios
    .put<void>(path, {
      skills: skills.map(({ id }) => ({ name: id })),
    } satisfies AttachedSkillsRequest)
    .then(() => undefined);

export const updateArchetypeSkills = ({
  archetypeId,
  skills,
}: {
  archetypeId: number;
  skills: IdRef[];
}) => putSkills(pathOf(P.archetypeSkills, { id: archetypeId }), skills);

export const updateTargetProfileSkills = ({
  archetypeId,
  targetProfileId,
  skills,
}: {
  archetypeId: number;
  targetProfileId: number;
  skills: IdRef[];
}) =>
  putSkills(
    pathOf(P.targetProfileSkills, {
      id: archetypeId,
      profile: targetProfileId,
    }),
    skills
  );

export const updateApplicationSkills = ({
  applicationId,
  skills,
}: {
  applicationId: number;
  skills: IdRef[];
}) => putSkills(pathOf(P.applicationSkills, { id: applicationId }), skills);
