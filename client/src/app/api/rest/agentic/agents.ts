import {
  Agent,
  AgentModelUse,
  AgentRequest,
  EntityId,
  WithId,
  assertNotRenamed,
} from "../../../agentic";
import {
  AgentNames,
  NameIndex,
  toAgent,
  toAgentModelUse,
  toAgentSpec,
  toCreateMetadata,
  toDefaultAgentImage,
  toDisplayName,
  toSkill,
} from "../../../agentic/adapters";
import * as hub from "../agent-runs";

import { FieldPaths, hubCall } from "./errors";
import {
  joinedList,
  readAgents,
  readAllAgents,
  readGateways,
  readSkillCards,
  readSkillCollections,
} from "./lists";
import { proposedFields } from "./proposed-fields";

// ---------------------------------------------------------------------------
// Agents: Agents at `/hub/agentic/agents`, only the Konveyor-managed ones
// (`?filter=managed:true`). `model` is the first of `spec.gateways`, `skills`
// `spec.skillCards`. The display name is the create-time annotation; a new
// Agent runs the image of the operator's own Agents, else
// `DEFAULT_AGENT_IMAGE` (the form has no image field). Proposed:
// `displayName` and `description` (`entityDescriptions`) and
// `capabilities` (`agentCapabilities`).
// ---------------------------------------------------------------------------

const AGENT_FIELDS: FieldPaths = {
  "spec.displayName": "name",
  "spec.description": "description",
  "spec.capabilities": "capabilities",
  "spec.prompt": "prompt",
  "spec.gateways": "model",
  "spec.skillCards": "skills",
  "spec.skillCollections": "skillCollections",
  "spec.params": "parameters",
};

const namesOf = <T extends { metadata: { name?: string } }>(
  items: T[] | undefined,
  name: (item: T) => string
): NameIndex | undefined =>
  items != null
    ? new Map(items.map((item) => [item.metadata.name ?? "", name(item)]))
    : undefined;

/** Display names of what Agents reference: Skills, Models and collections. */
const agentNames = async (): Promise<AgentNames> => {
  const [cards, gateways, collections] = await Promise.all([
    joinedList(readSkillCards),
    joinedList(readGateways),
    joinedList(readSkillCollections),
  ]);
  return {
    skills: namesOf(cards, (card) => toSkill(card).name),
    models: namesOf(gateways, (gateway) =>
      toDisplayName(gateway.metadata, gateway.spec)
    ),
    skillCollections: namesOf(collections, (collection) =>
      toDisplayName(collection.metadata, collection.spec)
    ),
  };
};

/**
 * The Models every Agent on the Hub names, managed or not (the list is read
 * unfiltered): a Model's usage and its Delete check. The Hub deletes a
 * Gateway an Agent still names, and that Agent then stops being Ready.
 */
export const getAgentModelUses = async (): Promise<AgentModelUse[]> =>
  (await hubCall(readAllAgents)).map(toAgentModelUse);

export const getAgents = async (): Promise<Agent[]> => {
  const [agents, names] = await Promise.all([
    hubCall(readAgents),
    agentNames(),
  ]);
  return agents.map((agent) => toAgent(agent, names));
};

export const getAgentById = async (agentId: EntityId): Promise<Agent> => {
  const [agent, names] = await Promise.all([
    hubCall(() => hub.getAgent(agentId)),
    agentNames(),
  ]);
  return toAgent(agent, names);
};

/**
 * Creates an Agent with the image of the listed operator-managed Agents
 * (`toDefaultAgentImage`); when the list cannot be read, the default image.
 */
export const createAgent = async (request: AgentRequest): Promise<Agent> => {
  const image = toDefaultAgentImage((await joinedList(readAgents)) ?? []);
  return toAgent(
    await hubCall(
      () =>
        hub.createAgent(
          toCreateMetadata(request.name),
          toAgentSpec(request, { image }, proposedFields())
        ),
      AGENT_FIELDS
    )
  );
};

/**
 * Replaces the Agent's spec over its current one (image, git config,
 * execution limits and further gateways are kept). Without
 * `entityDescriptions` the name cannot change (`RenameNotSupportedError`,
 * before any write).
 */
export const updateAgent = async ({
  id: agentId,
  ...request
}: WithId<AgentRequest>) => {
  const proposed = proposedFields();
  const current = await hubCall(() => hub.getAgent(agentId));
  if (!proposed.descriptions) {
    assertNotRenamed(toAgent(current), request.name);
  }
  await hubCall(
    () =>
      hub.updateAgent(agentId, toAgentSpec(request, current.spec, proposed)),
    AGENT_FIELDS
  );
};

export const deleteAgent = (agentId: EntityId) =>
  hubCall(() => hub.deleteAgent(agentId));
