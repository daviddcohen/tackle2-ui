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

import type { ProposedCapabilities } from "../capabilities";
import { Agent, AgentParameter, AgentRequest, AgentUse } from "../types";

import {
  NameIndex,
  isOperatorManaged,
  toDescribedSpec,
  toDisplayName,
  toEntityId,
  toEntityRef,
  toReadiness,
  toUpdateTime,
} from "./common";

/**
 * Used when the operator lists no agent of its own: the CRD requires an image
 * and the form does not ask for one.
 */
export const DEFAULT_AGENT_IMAGE = "quay.io/konveyor/agent-java:latest";

/**
 * The image of the operator's own agents: on a disconnected cluster that is a
 * mirror, not the upstream `:latest`. The Java agent's comes first.
 */
export const toDefaultAgentImage = (
  agents: readonly Crd.AgentResource[]
): string => {
  const shipped = agents.filter(isOperatorManaged);
  const java = shipped.find(
    (agent) =>
      agent.metadata.annotations?.[RELATED_IMAGE_ANNOTATION] ===
      AGENT_JAVA_RELATED_IMAGE
  );
  return (java ?? shipped[0])?.spec.image ?? DEFAULT_AGENT_IMAGE;
};

export interface AgentNames {
  skills?: NameIndex;
  models?: NameIndex;
  skillCollections?: NameIndex;
}

export const toParameter = (param: Crd.AgentParam): AgentParameter => ({
  name: param.name,
  type: param.type ?? "string",
  description: param.description ?? "",
  defaultValue: param.default,
  required: param.required,
});

export const toAgent = (
  resource: Crd.AgentResource | ProposedAgentResource,
  names: AgentNames = {}
): Agent => {
  const spec: ProposedAgentSpec = resource.spec;
  const [firstGateway, ...otherGateways] = spec.gateways ?? [];
  const readiness = toReadiness(resource);
  return {
    id: toEntityId(resource.metadata),
    name: toDisplayName(resource.metadata, spec),
    description: spec.description ?? "",
    model:
      firstGateway != null
        ? toEntityRef(firstGateway.ref, names.models)
        : { id: "", name: "" },
    ...(otherGateways.length > 0
      ? {
          otherModels: otherGateways.map(({ ref }) =>
            toEntityRef(ref, names.models)
          ),
        }
      : {}),
    skills: (spec.skillCards ?? []).map(({ ref }) =>
      toEntityRef(ref, names.skills)
    ),
    skillCollections: (spec.skillCollections ?? []).map(({ ref }) =>
      toEntityRef(ref, names.skillCollections)
    ),
    prompt: spec.prompt ?? "",
    capabilities: Array.isArray(spec.capabilities)
      ? spec.capabilities.filter((one) => typeof one === "string")
      : [],
    parameters: (spec.params ?? []).map(toParameter),
    ...(readiness != null ? { readiness } : {}),
    operatorManaged: isOperatorManaged(resource),
    createTime: resource.metadata.creationTimestamp,
    updateTime: toUpdateTime(resource.metadata),
  };
};

export const toAgentUse = (resource: Crd.AgentResource): AgentUse => ({
  id: toEntityId(resource.metadata),
  name: toDisplayName(resource.metadata, resource.spec),
  modelIds: (resource.spec.gateways ?? []).map(({ ref }) => ref),
  skillIds: (resource.spec.skillCards ?? []).map(({ ref }) => ref),
  collectionIds: (resource.spec.skillCollections ?? []).map(({ ref }) => ref),
  isListed: resource.metadata.labels?.[MANAGED_LABEL] === "true",
});

/** What the request cannot supply. On an update it is the current spec. */
export type AgentSpecBase = Pick<Crd.AgentResourceSpec, "image"> &
  Partial<ProposedAgentSpec>;

const toCrdParam = (
  param: AgentParameter,
  current: Crd.AgentParam | undefined
): Crd.AgentParam => ({
  ...current,
  name: param.name,
  type: param.type,
  description: param.description || undefined,
  default: param.defaultValue,
  required: param.required,
});

const keepEntries = <T extends { ref: string }>(
  refs: { id: string }[],
  current: T[] = []
) =>
  refs.map(({ id }) => ({
    ...current.find(({ ref }) => ref === id),
    ref: id,
  }));

/**
 * The form knows one Model: it replaces the first Gateway, and the others stay.
 */
export const toAgentSpec = (
  request: AgentRequest,
  base: AgentSpecBase,
  proposed: Partial<ProposedCapabilities> = {}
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
    skillCards: keepEntries(request.skills, base.skillCards),
    skillCollections: keepEntries(
      request.skillCollections,
      base.skillCollections
    ),
    params: request.parameters.map((param) =>
      toCrdParam(param, baseParams.get(param.name))
    ),
  };
};
