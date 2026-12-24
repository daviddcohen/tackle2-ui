import axios from "axios";

import type {
  AgentResource,
  AgentResourceSpec,
  AgentRun,
  AgentWorkflow,
  AgentWorkflowRun,
  AgentWorkflowSpec,
  CreateRunInput,
  CreateWorkflowRunInput,
  Gateway,
  ObjectMeta,
  SkillCard,
  SkillCardSpec,
  SkillCollection,
  SkillCollectionSpec,
} from "../agentic/contract";
import { APPLICATION_LABEL } from "../agentic/contract";

import { HUB_AGENTIC_PATHS } from "./agentic/paths";

const {
  agentRuns: AGENT_RUNS,
  agents: AGENTS,
  skills: SKILL_CARDS,
  skillCollections: SKILL_COLLECTIONS,
  gateways: GATEWAYS,
  workflows: WORKFLOWS,
  workflowRuns: WORKFLOW_RUNS,
} = HUB_AGENTIC_PATHS;

/**
 * The metadata a create sends: a name, or the full metadata (name plus the
 * annotations and labels the Hub keeps on create).
 */
const createMetadata = (meta: string | ObjectMeta): ObjectMeta =>
  typeof meta === "string" ? { name: meta } : meta;

// The catalog lists only hub-managed (konveyor.io/managed=true) agents and
// workflows. The hub's list default is everything in the namespace, including
// CRs applied with kubectl; older hubs ignore the filter and apply the label
// selector themselves, so both return the same set.
const MANAGED_AGENTS = `${AGENTS}?filter=managed:true`;
const MANAGED_WORKFLOWS = `${WORKFLOWS}?filter=managed:true`;

export const getAgentRuns = (): Promise<AgentRun[]> =>
  axios.get<AgentRun[]>(AGENT_RUNS).then(({ data }) => data);

export const getAgentRun = (name: string): Promise<AgentRun> =>
  axios
    .get<AgentRun>(`${AGENT_RUNS}/${encodeURIComponent(name)}`)
    .then(({ data }) => data);

export const deleteAgentRun = (name: string): Promise<void> =>
  axios
    .delete(`${AGENT_RUNS}/${encodeURIComponent(name)}`)
    .then(() => undefined);

const paramList = (params?: Record<string, string>) =>
  params && Object.keys(params).length > 0
    ? Object.entries(params).map(([name, value]) => ({ name, value }))
    : undefined;

const runMetadata = (applicationRef?: string) => ({
  generateName: "ui-",
  ...(applicationRef
    ? { labels: { [APPLICATION_LABEL]: applicationRef } }
    : {}),
});

// App-context env rides spec.env from the CLIENT per the agreed contract
// split: the creating client owns APP_ID / TARGET_BRANCH, the hub owns
// HUB_BASE_URL and the minted token Secret. The harness fail-fasts without
// APP_ID, so this is load-bearing for every managed-agent run.
const appContextEnv = (applicationRef?: string, targetBranch?: string) => {
  const env = [
    ...(applicationRef ? [{ name: "APP_ID", value: applicationRef }] : []),
    ...(targetBranch ? [{ name: "TARGET_BRANCH", value: targetBranch }] : []),
  ];
  return env.length > 0 ? { env } : {};
};

export const createAgentRun = (input: CreateRunInput): Promise<AgentRun> =>
  axios
    .post<AgentRun>(AGENT_RUNS, {
      metadata: runMetadata(input.applicationRef),
      spec: {
        agentRef: input.agentRef,
        ...(paramList(input.params) ? { params: paramList(input.params) } : {}),
        ...(input.instructions !== undefined
          ? { instructions: input.instructions }
          : {}),
        ...(input.gateway ? { gateway: input.gateway } : {}),
        ...(input.mode || input.askUser
          ? {
              execution: {
                ...(input.mode ? { mode: input.mode } : {}),
                ...(input.askUser ? { askUser: true } : {}),
              },
            }
          : {}),
        ...appContextEnv(input.applicationRef, input.targetBranch),
      },
    })
    .then(({ data }) => data);

export const getAgents = (): Promise<AgentResource[]> =>
  axios.get<AgentResource[]>(MANAGED_AGENTS).then(({ data }) => data);

/**
 * Every Agent, managed or not: for reference checks, since the Hub does
 * not check references on delete and an Agent created with kubectl or
 * GitOps uses Gateways too.
 */
export const getAllAgents = (): Promise<AgentResource[]> =>
  axios.get<AgentResource[]>(AGENTS).then(({ data }) => data);

// The hub's ACP WebSocket requires a nonce in BOTH auth modes (single-use,
// ~30s TTL) — mint one per dial attempt, never reuse across retries. A 404
// from the mint endpoint means a pre-nonce hub build; callers then dial
// without a nonce.
export const mintAcpNonce = async (runName: string): Promise<string | null> => {
  try {
    const { data } = await axios.post<string>(
      `${AGENT_RUNS}/${encodeURIComponent(runName)}/acp/nonce`
    );
    return data;
  } catch (err) {
    if (
      axios.isAxiosError(err) &&
      (err.response?.status === 404 || err.response?.status === 405)
    ) {
      return null;
    }
    throw err;
  }
};

export const getAgenticAcpUrl = (runName: string, nonce?: string): string => {
  const { protocol, host } = window.location;
  const wsProto = protocol === "https:" ? "wss:" : "ws:";
  const base = `${wsProto}//${host}/hub/agentic/agentruns/${encodeURIComponent(runName)}/acp`;
  return nonce ? `${base}?nonce=${encodeURIComponent(nonce)}` : base;
};

// ---------------------------------------------------------- Agents (CRUD)

export const getAgent = (name: string): Promise<AgentResource> =>
  axios
    .get<AgentResource>(`${AGENTS}/${encodeURIComponent(name)}`)
    .then(({ data }) => data);

export const createAgent = (
  meta: string | ObjectMeta,
  spec: AgentResourceSpec
): Promise<AgentResource> =>
  axios
    .post<AgentResource>(AGENTS, { metadata: createMetadata(meta), spec })
    .then(({ data }) => data);

export const updateAgent = (
  name: string,
  spec: AgentResourceSpec
): Promise<void> =>
  axios
    .put(`${AGENTS}/${encodeURIComponent(name)}`, { metadata: { name }, spec })
    .then(() => undefined);

export const deleteAgent = (name: string): Promise<void> =>
  axios.delete(`${AGENTS}/${encodeURIComponent(name)}`).then(() => undefined);

// ------------------------------------------------------- Skill Cards (CRUD)

export const getSkillCards = (): Promise<SkillCard[]> =>
  axios.get<SkillCard[]>(SKILL_CARDS).then(({ data }) => data);

export const getSkillCard = (name: string): Promise<SkillCard> =>
  axios
    .get<SkillCard>(`${SKILL_CARDS}/${encodeURIComponent(name)}`)
    .then(({ data }) => data);

export const createSkillCard = (
  meta: string | ObjectMeta,
  spec: SkillCardSpec
): Promise<SkillCard> =>
  axios
    .post<SkillCard>(SKILL_CARDS, { metadata: createMetadata(meta), spec })
    .then(({ data }) => data);

export const updateSkillCard = (
  name: string,
  spec: SkillCardSpec
): Promise<void> =>
  axios
    .put(`${SKILL_CARDS}/${encodeURIComponent(name)}`, {
      metadata: { name },
      spec,
    })
    .then(() => undefined);

export const deleteSkillCard = (name: string): Promise<void> =>
  axios
    .delete(`${SKILL_CARDS}/${encodeURIComponent(name)}`)
    .then(() => undefined);

// -------------------------------------------------- Skill Collections (CRUD)

export const getSkillCollections = (): Promise<SkillCollection[]> =>
  axios.get<SkillCollection[]>(SKILL_COLLECTIONS).then(({ data }) => data);

export const getSkillCollection = (name: string): Promise<SkillCollection> =>
  axios
    .get<SkillCollection>(`${SKILL_COLLECTIONS}/${encodeURIComponent(name)}`)
    .then(({ data }) => data);

export const createSkillCollection = (
  meta: string | ObjectMeta,
  spec: SkillCollectionSpec
): Promise<SkillCollection> =>
  axios
    .post<SkillCollection>(SKILL_COLLECTIONS, {
      metadata: createMetadata(meta),
      spec,
    })
    .then(({ data }) => data);

export const updateSkillCollection = (
  name: string,
  spec: SkillCollectionSpec
): Promise<void> =>
  axios
    .put(`${SKILL_COLLECTIONS}/${encodeURIComponent(name)}`, {
      metadata: { name },
      spec,
    })
    .then(() => undefined);

export const deleteSkillCollection = (name: string): Promise<void> =>
  axios
    .delete(`${SKILL_COLLECTIONS}/${encodeURIComponent(name)}`)
    .then(() => undefined);

// ------------------------------------------------------------ Gateways (CRUD)

export const getGateways = (): Promise<Gateway[]> =>
  axios.get<Gateway[]>(GATEWAYS).then(({ data }) => data);

export const getGateway = (name: string): Promise<Gateway> =>
  axios
    .get<Gateway>(`${GATEWAYS}/${encodeURIComponent(name)}`)
    .then(({ data }) => data);

/**
 * Creates a Gateway. `credentialRef` may be left out only with the capability
 * `providers`: the Hub then takes it from the Provider that the label
 * `konveyor.io/provider` names.
 */
export const createGateway = (
  meta: string | ObjectMeta,
  spec: Omit<Gateway["spec"], "credentialRef"> &
    Partial<Pick<Gateway["spec"], "credentialRef">>
): Promise<Gateway> =>
  axios
    .post<Gateway>(GATEWAYS, { metadata: createMetadata(meta), spec })
    .then(({ data }) => data);

/**
 * Replaces a Gateway's spec. `labels` is for the label `konveyor.io/provider`,
 * which the Hub reads only with the capability `providers`.
 */
export const updateGateway = (
  name: string,
  spec: Gateway["spec"],
  labels?: Record<string, string>
): Promise<void> =>
  axios
    .put(`${GATEWAYS}/${encodeURIComponent(name)}`, {
      metadata: labels != null ? { name, labels } : { name },
      spec,
    })
    .then(() => undefined);

export const deleteGateway = (name: string): Promise<void> =>
  axios.delete(`${GATEWAYS}/${encodeURIComponent(name)}`).then(() => undefined);

// --------------------------------------------------------- Workflows (CRUD)

export const getWorkflows = (): Promise<AgentWorkflow[]> =>
  axios.get<AgentWorkflow[]>(MANAGED_WORKFLOWS).then(({ data }) => data);

/**
 * Every AgentWorkflow, managed or not: for reference checks, since the Hub
 * does not check references on delete and a workflow applied with kubectl
 * or GitOps names Agents too.
 */
export const getAllWorkflows = (): Promise<AgentWorkflow[]> =>
  axios.get<AgentWorkflow[]>(WORKFLOWS).then(({ data }) => data);

export const getWorkflow = (name: string): Promise<AgentWorkflow> =>
  axios
    .get<AgentWorkflow>(`${WORKFLOWS}/${encodeURIComponent(name)}`)
    .then(({ data }) => data);

export const createWorkflow = (
  meta: string | ObjectMeta,
  spec: AgentWorkflowSpec
): Promise<AgentWorkflow> =>
  axios
    .post<AgentWorkflow>(WORKFLOWS, { metadata: createMetadata(meta), spec })
    .then(({ data }) => data);

export const updateWorkflow = (
  name: string,
  spec: AgentWorkflowSpec
): Promise<void> =>
  axios
    .put(`${WORKFLOWS}/${encodeURIComponent(name)}`, {
      metadata: { name },
      spec,
    })
    .then(() => undefined);

export const deleteWorkflow = (name: string): Promise<void> =>
  axios
    .delete(`${WORKFLOWS}/${encodeURIComponent(name)}`)
    .then(() => undefined);

// ----------------------------------------------------- Workflow Runs (CRUD)

export const getWorkflowRuns = (): Promise<AgentWorkflowRun[]> =>
  axios.get<AgentWorkflowRun[]>(WORKFLOW_RUNS).then(({ data }) => data);

export const getWorkflowRun = (name: string): Promise<AgentWorkflowRun> =>
  axios
    .get<AgentWorkflowRun>(`${WORKFLOW_RUNS}/${encodeURIComponent(name)}`)
    .then(({ data }) => data);

export const deleteWorkflowRun = (name: string): Promise<void> =>
  axios
    .delete(`${WORKFLOW_RUNS}/${encodeURIComponent(name)}`)
    .then(() => undefined);

// The workflow run carries the application the same way as an AgentRun: the
// `konveyor.io/application` label plus APP_ID / TARGET_BRANCH in spec.env
// (the creating client owns those; the Hub only adds HUB_BASE_URL and the
// token Secret). `instructions` has no AgentWorkflowRun spec field and is not
// sent: the Hub decodes request bodies strictly and would reject it.
export const createWorkflowRun = (
  input: CreateWorkflowRunInput
): Promise<AgentWorkflowRun> =>
  axios
    .post<AgentWorkflowRun>(WORKFLOW_RUNS, {
      metadata: runMetadata(input.applicationRef),
      spec: {
        workflowRef: input.workflowRef,
        ...(paramList(input.params) ? { params: paramList(input.params) } : {}),
        ...(input.gateway ? { gateway: input.gateway } : {}),
        ...appContextEnv(input.applicationRef, input.targetBranch),
      },
    })
    .then(({ data }) => data);
