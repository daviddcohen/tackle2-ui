import { differenceBy, unionBy } from "lodash-es";

import {
  Agent,
  AgentRequest,
  AgentUpdate,
  AgentUse,
  EntityId,
  IdRef,
  IdRefChanges,
  WithId,
  assertNotRenamed,
} from "../../../agentic";
import {
  AgentNames,
  toAgent,
  toAgentSpec,
  toAgentUse,
  toCreateMetadata,
  toDefaultAgentImage,
  toDisplayName,
} from "../../../agentic/adapters";
import { capabilities } from "../../../agentic/capabilities";
import * as hub from "../agent-runs";

import { asSaved } from "./as-saved";
import { named, skillNames } from "./execution-common";
import {
  joinedList,
  readAgents,
  readAllAgents,
  readGateways,
  readSkillCollections,
} from "./lists";

const referenceNames = async (): Promise<AgentNames> => {
  const [skills, gateways, collections] = await Promise.all([
    skillNames(),
    joinedList(readGateways),
    joinedList(readSkillCollections),
  ]);
  return {
    skills,
    models: named(gateways, (gateway) =>
      toDisplayName(gateway.metadata, gateway.spec)
    ),
    skillCollections: named(collections, (collection) =>
      toDisplayName(collection.metadata, collection.spec)
    ),
  };
};

export const getAgentUses = async (): Promise<AgentUse[]> =>
  (await readAllAgents()).map(toAgentUse);

export const getAgents = async (): Promise<Agent[]> => {
  const [agents, names] = await Promise.all([readAgents(), referenceNames()]);
  return agents.map((agent) => toAgent(agent, names));
};

export const getAgentById = async (agentId: EntityId): Promise<Agent> => {
  const [agent, names] = await Promise.all([
    hub.getAgent(agentId),
    referenceNames(),
  ]);
  return toAgent(agent, names);
};

/**
 * No agent is created when the image cannot be read: no page shows it, so a
 * guess would stay unseen.
 */
export const createAgent = async (request: AgentRequest): Promise<Agent> => {
  const image = toDefaultAgentImage(await readAgents());
  return toAgent(
    await hub.createAgent(
      toCreateMetadata(request.name),
      toAgentSpec(request, { image }, capabilities)
    )
  );
};

const withChanges = (
  current: IdRef[] = [],
  { add, remove }: IdRefChanges
): IdRef[] => unionBy(differenceBy(current, remove, "id"), add, "id");

/**
 * Applies the changes to the agent as the Hub has it now, so that what another
 * user saved meanwhile is kept. The parameters are saved as a whole: the later
 * save wins.
 */
export const updateAgent = async ({
  id: agentId,
  skills,
  skillCollections,
  ...changes
}: WithId<AgentUpdate>): Promise<Agent> => {
  const current = await hub.getAgent(agentId);
  const agent = toAgent(current);
  const request: AgentRequest = {
    ...agent,
    ...changes,
    skills: withChanges(agent.skills, skills),
    skillCollections: withChanges(agent.skillCollections, skillCollections),
  };
  if (!capabilities.entityDescriptions) assertNotRenamed(agent, request.name);
  const spec = toAgentSpec(request, current.spec, capabilities);
  await hub.updateAgent(agentId, spec);
  return toAgent(asSaved(current, spec));
};

export const deleteAgent = (agentId: EntityId) => hub.deleteAgent(agentId);
