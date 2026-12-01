/**
 * Agent (domain) <-> Agent (konveyor.io/v1alpha1, `/hub/agentic/agents`).
 * Agent test runs are in `agent-runs.ts`.
 */
import type * as Crd from "@app/api/agentic/contract";
import {
  AGENT_JAVA_RELATED_IMAGE,
  MANAGED_LABEL,
  RELATED_IMAGE_ANNOTATION,
} from "@app/api/agentic/contract";
import type {
  ProposedAgentResource,
  ProposedAgentSpec,
} from "@app/api/agentic/proposed";

import { Agent, AgentModelUse, AgentParameter, AgentRequest } from "../types";

import {
  NameIndex,
  ProposedFields,
  isOperatorManaged,
  toDescribedSpec,
  toDisplayName,
  toEntityId,
  toEntityRef,
  toReadiness,
  toUpdateTime,
  withReadinessPending,
} from "./common";

/**
 * The image a new Agent runs when no operator-managed Agent is listed (the
 * CRD requires one and the Agent form does not ask): the Konveyor Java
 * migration agent, as the controller's own defaults name it.
 */
export const DEFAULT_AGENT_IMAGE = "quay.io/konveyor/agent-java:latest";

/**
 * The image a new Agent runs: the one the operator gave its own Agents.
 * On an operator install that is the release's image (a pinned tag, or a
 * mirror on a disconnected cluster), not the upstream `:latest`. Prefers a
 * shipped Agent annotated with the Java agent's related image, then any
 * shipped Agent with an image, then `DEFAULT_AGENT_IMAGE`.
 */
export const toDefaultAgentImage = (
  agents: readonly Crd.AgentResource[]
): string => {
  const shipped = agents.filter(
    (agent) => isOperatorManaged(agent) && !!agent.spec.image
  );
  const java = shipped.find(
    (agent) =>
      agent.metadata.annotations?.[RELATED_IMAGE_ANNOTATION] ===
      AGENT_JAVA_RELATED_IMAGE
  );
  return (java ?? shipped[0])?.spec.image ?? DEFAULT_AGENT_IMAGE;
};

/** Display names an Agent read joins, by resource name. */
export interface AgentNames {
  skills?: NameIndex;
  models?: NameIndex;
  skillCollections?: NameIndex;
}

const toParameter = (param: Crd.AgentParam): AgentParameter => ({
  name: param.name,
  type: param.type ?? "string",
  description: param.description ?? "",
  defaultValue: param.default,
});

/**
 * Agent CRD -> Agent. `names` resolves the display names of its Skills,
 * Model and Skill collections (each falls back to the resource name).
 * `name` is the proposed `spec.displayName`, else the display-name
 * annotation, else the resource name; `description` and `capabilities` are
 * the proposed spec fields, else "" and []. `model` is the first of
 * `spec.gateways` (the domain holds one Model); with no gateways it is
 * `{ id: "", name: "" }`. A parameter's `required` flag is not modelled.
 * `operatorManaged` marks the operator's built-in Agents; `updateTime` is
 * the last spec write (`metadata.managedFields`).
 */
export const toAgent = (
  resource: Crd.AgentResource | ProposedAgentResource,
  names: AgentNames = {}
): Agent => {
  const spec: ProposedAgentSpec = resource.spec;
  const firstGateway = spec.gateways?.[0]?.ref;
  const readiness = toReadiness(resource);
  return {
    id: toEntityId(resource.metadata),
    name: toDisplayName(resource.metadata, spec),
    description: spec.description ?? "",
    model:
      firstGateway != null
        ? toEntityRef(firstGateway, names.models)
        : { id: "", name: "" },
    skills: (spec.skillCards ?? []).map(({ ref }) =>
      toEntityRef(ref, names.skills)
    ),
    skillCollections: (spec.skillCollections ?? []).map(({ ref }) =>
      toEntityRef(ref, names.skillCollections)
    ),
    prompt: spec.prompt ?? "",
    capabilities: spec.capabilities ?? [],
    parameters: (spec.params ?? []).map(toParameter),
    ...(readiness != null ? { readiness } : {}),
    ...withReadinessPending(resource),
    operatorManaged: isOperatorManaged(resource),
    createTime: resource.metadata.creationTimestamp,
    updateTime: toUpdateTime(resource.metadata),
  };
};

/** The Models an Agent names, for a Model's usage and its Delete check. */
export const toAgentModelUse = (
  resource: Crd.AgentResource
): AgentModelUse => ({
  id: toEntityId(resource.metadata),
  name: toDisplayName(resource.metadata, resource.spec),
  modelIds: (resource.spec.gateways ?? []).map(({ ref }) => ref),
  isListed: resource.metadata.labels?.[MANAGED_LABEL] === "true",
});

/**
 * What an Agent spec needs that an `AgentRequest` cannot supply: the agent
 * `image` (required by the CRD). On update pass the current `agent.spec`: the
 * Hub replaces the whole spec, so `gitConfig`, `execution` limits, extra
 * gateways and parameter `required` flags are kept from it.
 */
export type AgentSpecBase = Pick<Crd.AgentResourceSpec, "image"> &
  Partial<ProposedAgentSpec>;

/**
 * A parameter in the CRD: the request's fields over the current parameter of
 * the same name (so fields the domain does not model survive). The controller
 * rejects a parameter that is `required` and has a non-empty `default` (CEL
 * rule on `AgentParam`), so a default clears the kept `required` flag: a
 * parameter with a default is optional by definition.
 */
const toCrdParam = (
  param: AgentParameter,
  current: Crd.AgentParam | undefined
): Crd.AgentParam => {
  const hasDefault = param.defaultValue != null && param.defaultValue !== "";
  return {
    ...current,
    name: param.name,
    type: param.type,
    description: param.description || undefined,
    default: hasDefault ? param.defaultValue : undefined,
    required: hasDefault ? undefined : current?.required,
  };
};

/**
 * AgentRequest -> Agent spec, spread over `base`. The request's Model replaces
 * the first gateway; any further gateways in `base` are kept. The proposed
 * `displayName` and `description` are written when `proposed.descriptions`
 * is on and `capabilities` when `proposed.agentCapabilities` is on;
 * otherwise they are not sent. Without `proposed.descriptions`, `name` (the
 * create-time annotation, immutable: see `assertNotRenamed`) is not written.
 */
export const toAgentSpec = (
  request: AgentRequest,
  base: AgentSpecBase,
  proposed: ProposedFields = {}
): ProposedAgentSpec => {
  const modelRef = request.model.id;
  const otherGateways = (base.gateways ?? [])
    .slice(1)
    .filter(({ ref }) => ref !== modelRef);
  const baseParams = new Map((base.params ?? []).map((p) => [p.name, p]));
  return {
    ...base,
    ...toDescribedSpec(request, proposed),
    ...(proposed.agentCapabilities
      ? { capabilities: request.capabilities }
      : {}),
    prompt: request.prompt,
    gateways: [
      ...(modelRef !== "" ? [{ ref: modelRef }] : []),
      ...otherGateways,
    ],
    skillCards: request.skills.map(({ id }) => ({ ref: id })),
    skillCollections: request.skillCollections.map(({ id }) => ({ ref: id })),
    params: request.parameters.map((param) =>
      toCrdParam(param, baseParams.get(param.name))
    ),
  };
};
