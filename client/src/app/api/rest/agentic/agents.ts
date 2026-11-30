import axios from "axios";

import { Agent, AgentRequest, EntityId, WithId } from "../../../agentic";

import { AGENTIC_ENDPOINTS, id } from "./paths";

const { agents: AGENTS } = AGENTIC_ENDPOINTS;

// ---------------------------------------------------------------------------
// Agents. Real backend: exists for reads, update and delete; create is
// partial. `/hub/agentic/agents` (Agent CRD): `model` maps to
// `spec.gateways[]`, `skills` to `spec.skillCards[]`; the CRD requires
// `spec.image`, which the form has no field for; `description` and
// `capabilities` have no CRD field.
// ---------------------------------------------------------------------------

export const getAgents = () =>
  axios.get<Agent[]>(AGENTS).then(({ data }) => data);

export const getAgentById = (agentId: EntityId) =>
  axios.get<Agent>(`${AGENTS}/${id(agentId)}`).then(({ data }) => data);

export const createAgent = (request: AgentRequest) =>
  axios.post<Agent>(AGENTS, request).then(({ data }) => data);

export const updateAgent = ({
  id: agentId,
  ...request
}: WithId<AgentRequest>) =>
  axios.put<void>(`${AGENTS}/${id(agentId)}`, request).then(() => undefined);

export const deleteAgent = (agentId: EntityId) =>
  axios.delete<void>(`${AGENTS}/${id(agentId)}`).then(() => undefined);
