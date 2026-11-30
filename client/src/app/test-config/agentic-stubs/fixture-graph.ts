/**
 * The fixture state of the current test. Agentic resources are Hub
 * resources that reference each other by name, and one domain read is
 * several Hub reads (an Agent's skill names come from the SkillCards list,
 * a plan run's from its workflow runs and the stage AgentRuns they name).
 * So the stubs do not serve one route per group: every group's fixtures go
 * into this graph, and the Hub routes (`config-reads.ts`,
 * `config-writes.ts`, `execution-reads.ts`, `execution-writes.ts`) answer
 * from it.
 *
 * - `layers`: per read group, what `stubAgentic`, `stubAgenticError` and
 *   `stubAgenticPending` set, newest first (a later call overrides an
 *   earlier one; a pending layer holds, then defers to the layer below).
 * - `served`: the configuration objects last served, by kind and name, and
 *   the order of the last list: a write is decoded against what the app
 *   read before it (the REST layer reads before every write).
 * - `created`: configuration objects created by recorded writes.
 * - `execution`: the same for the execution plane (`ExecutionState`).
 * - `recorded`: the write groups the test records (`recordAgenticWrites`).
 *
 * Reset after each test.
 */
import type { SetupServer } from "msw/node";

import type {
  ProposedAgentRun,
  ProposedWorkflow,
  ProposedWorkflowRun,
} from "@app/api/agentic/proposed";

import { betweenTests } from "./held";
import type { AgenticReadGroup, AgenticReads } from "./read-routes";
import { AgenticError, type AgenticReply, resolveReply } from "./replies";

/** The read groups served from the configuration plane's Hub resources. */
export const CONFIG_READ_GROUPS = [
  "skills",
  "skillPlans",
  "skillCollections",
  "models",
  "providers",
  "availableModels",
  "agents",
] as const satisfies readonly AgenticReadGroup[];

export type ConfigReadGroup = (typeof CONFIG_READ_GROUPS)[number];

export const isConfigReadGroup = (
  group: AgenticReadGroup
): group is ConfigReadGroup =>
  (CONFIG_READ_GROUPS as readonly string[]).includes(group);

/** The write groups whose operations are configuration resource writes. */
export const CONFIG_WRITE_GROUPS = [
  "skills",
  "skillCollections",
  "skillAssociations",
  "models",
  "providers",
  "agents",
] as const;

export type ConfigWriteGroup = (typeof CONFIG_WRITE_GROUPS)[number];

export const isConfigWriteGroup = (group: string): group is ConfigWriteGroup =>
  (CONFIG_WRITE_GROUPS as readonly string[]).includes(group);

type GroupReply<Group extends AgenticReadGroup> = AgenticReply<
  AgenticReads[Group]["data"],
  AgenticReads[Group]["request"]
>;

export type Layer =
  | { kind: "reply"; reply: GroupReply<AgenticReadGroup> }
  | { kind: "pending"; released: Promise<void> };

/** A Hub object as served: metadata with a name, and a spec. */
export interface HubObject {
  metadata: { name?: string; [key: string]: unknown };
  spec: Record<string, unknown>;
  [key: string]: unknown;
}

/** The Hub resource kinds of the configuration plane. */
export type ConfigKind =
  | "skills"
  | "skillCollections"
  | "gateways"
  | "providers"
  | "agents";

/**
 * What the execution routes last served, for the joins and write decoders
 * that come after: the workflows (plans) and workflow runs by name, the
 * stage AgentRuns the last workflow run list named, and the test runs the
 * last AgentRun list served.
 */
export interface ExecutionState {
  workflows: Map<string, ProposedWorkflow>;
  workflowRuns: Map<string, ProposedWorkflowRun>;
  /** Workflow run lists served: decisions after one list are one approval. */
  workflowRunReads: number;
  stageAgentRuns: Map<string, ProposedAgentRun>;
  /**
   * Names of the stage AgentRuns the last workflow run list named, and the
   * failure their reads get (the stage agent runs group failed).
   */
  stageAgentRunNames: Set<string>;
  stageAgentRunError?: AgenticError;
  testRuns: Map<string, ProposedAgentRun>;
  /** AgentRuns a recorded test run start created, readable by name. */
  createdAgentRuns: Map<string, ProposedAgentRun>;
  /** Decisions being rebuilt into one approval, by run, stage and list read. */
  decisions: Map<string, Promise<unknown>>;
}

interface Graph {
  layers: Partial<Record<AgenticReadGroup, Layer[]>>;
  served: Record<ConfigKind, Map<string, HubObject>>;
  servedOrder: Record<ConfigKind, string[]>;
  /** Lists served per kind: a new list read starts a new fan-out. */
  listReads: Record<ConfigKind, number>;
  created: Record<ConfigKind, Map<string, HubObject>>;
  execution: ExecutionState;
  /** The recorded write groups: each operation's reply and payloads. */
  recorded: Map<string, Recording>;
  /** Skill writes whose associations later requests fill in, by card. */
  skillWrites: Map<string, SkillWrite>;
  /** Fan-out operations being rebuilt, by operation and key. */
  fanOuts: Map<string, FanOut>;
  /** What each function layer last resolved to (data, not failures). */
  resolved: WeakMap<Layer, unknown>;
  /** Function fixtures still being answered, by group. */
  inFlight: Map<string, Set<Promise<unknown>>>;
  /** The server the stubs were registered on. */
  server?: SetupServer;
}

export interface Recording {
  expected: Record<string, unknown>;
  log: Record<string, unknown[]>;
}

/** A recorded Skill create or update, and the associations sent after it. */
export interface SkillWrite {
  entry: { associations?: unknown[] };
  /** The Agents that will use the card, once one association is sent. */
  agents?: string[];
  hub: unknown[];
}

/** A fan-out operation rebuilt from its requests. */
export interface FanOut {
  /** The list read the requests were made after. */
  epoch: number;
  members: string[];
  entry: Record<string, unknown>;
}

const kinds = <T>(make: () => T): Record<ConfigKind, T> => ({
  skills: make(),
  skillCollections: make(),
  gateways: make(),
  providers: make(),
  agents: make(),
});

const emptyExecution = (): ExecutionState => ({
  workflows: new Map(),
  workflowRuns: new Map(),
  workflowRunReads: 0,
  stageAgentRuns: new Map(),
  stageAgentRunNames: new Set(),
  testRuns: new Map(),
  createdAgentRuns: new Map(),
  decisions: new Map(),
});

const emptyGraph = (): Graph => ({
  layers: {},
  served: kinds(() => new Map()),
  servedOrder: kinds(() => []),
  listReads: kinds(() => 0),
  created: kinds(() => new Map()),
  execution: emptyExecution(),
  recorded: new Map(),
  skillWrites: new Map(),
  fanOuts: new Map(),
  resolved: new WeakMap(),
  inFlight: new Map(),
});

let graph = emptyGraph();

if (typeof afterEach === "function") {
  afterEach(() => {
    graph = emptyGraph();
  });
}

export const currentGraph = () => graph;

/** Notes the server the stubs are registered on. */
export const bindServer = (server: SetupServer) => {
  graph.server = server;
};

/** Puts a reply on top of a group's layers. */
export const pushReply = <Group extends AgenticReadGroup>(
  group: Group,
  reply: GroupReply<Group>
) => {
  graph.layers[group] = [
    { kind: "reply", reply: reply as GroupReply<AgenticReadGroup> },
    ...(graph.layers[group] ?? []),
  ];
};

/** Puts a hold on top of a group's layers. */
export const pushPending = (
  group: AgenticReadGroup,
  released: Promise<void>
) => {
  graph.layers[group] = [
    { kind: "pending", released },
    ...(graph.layers[group] ?? []),
  ];
};

/** No layer of the group answers: the group is not stubbed. */
export const NOT_STUBBED: unique symbol = Symbol("notStubbed");

export type Resolved<Group extends AgenticReadGroup> =
  | AgenticReads[Group]["data"]
  | AgenticError
  | typeof NOT_STUBBED;

export interface ResolveOptions {
  /**
   * Answer from the layers below a hold instead of waiting for it: for a
   * read that only needs to know what the group holds (the workflow runs
   * naming the stage AgentRuns whose own reads are held).
   */
  skipPending?: boolean;
}

/**
 * A function layer's answer to `request`, noted as in flight until it
 * settles (`settled`), and its data kept for `knownData`.
 */
const callLayer = (
  group: string,
  layer: Layer & { kind: "reply" },
  request: unknown
) => {
  const answer = resolveReply(layer.reply, request as never).then((data) => {
    if (!(data instanceof AgenticError)) graph.resolved.set(layer, data);
    return data;
  });
  const inFlight = graph.inFlight.get(group) ?? new Set();
  graph.inFlight.set(group, inFlight);
  inFlight.add(answer);
  const done = () => inFlight.delete(answer);
  answer.then(done, done);
  return answer;
};

const resolveLayers = async <Group extends AgenticReadGroup>(
  group: Group,
  request: AgenticReads[Group]["request"],
  { skipPending = false }: ResolveOptions = {}
): Promise<Resolved<Group>> => {
  for (const layer of graph.layers[group] ?? []) {
    if (layer.kind === "pending") {
      if (skipPending) continue;
      await layer.released;
      if (betweenTests()) return new AgenticError(503);
      continue;
    }
    const answer =
      typeof layer.reply === "function"
        ? await callLayer(group, layer, request)
        : layer.reply;
    return answer as AgenticReads[Group]["data"] | AgenticError;
  }
  return NOT_STUBBED;
};

/**
 * What the group's layers answer `request`: data, a failure, or
 * `NOT_STUBBED`. A pending layer holds until released, then defers to the
 * layer below; held past the end of the test, it answers 503.
 */
export const resolveGroup = <Group extends AgenticReadGroup>(
  group: Group,
  request: AgenticReads[Group]["request"],
  options?: ResolveOptions
): Promise<Resolved<Group>> => resolveLayers<Group>(group, request, options);

/** The group's top layer, or undefined when it is not stubbed. */
export const topLayer = (group: AgenticReadGroup): Layer | undefined =>
  graph.layers[group]?.[0];

/** True when the group has a layer (stubbed, failed or held). */
export const isStubbed = (group: AgenticReadGroup) =>
  (graph.layers[group] ?? []).length > 0;

/**
 * The group's fixture as given, when its top reply is plain data: what
 * other groups' references are resolved against. A function or a failure is
 * not consulted (calling a fixture function outside its own reads would
 * change what a test counts).
 */
export const literalData = <Group extends AgenticReadGroup>(
  group: Group
): AgenticReads[Group]["data"] | undefined => {
  // A hold defers to the layer below, so its references are that layer's.
  const top = graph.layers[group]?.find((layer) => layer.kind === "reply");
  if (top?.kind !== "reply") return undefined;
  const { reply } = top;
  return typeof reply === "function" || reply instanceof AgenticError
    ? undefined
    : (reply as AgenticReads[Group]["data"]);
};

/** True when the test stubbed any read. */
export const anyStubbed = () =>
  Object.values(graph.layers).some((layers) => layers.length > 0);

/** The recording of a write group, when the test records it. */
export const recording = (group: string) => graph.recorded.get(group);

/** Notes Hub objects as served (a list read replaces the list order). */
export const noteServed = (
  kind: ConfigKind,
  objects: HubObject[],
  isList: boolean
) => {
  for (const object of objects) {
    graph.served[kind].set(object.metadata.name ?? "", object);
  }
  if (isList) {
    graph.servedOrder[kind] = objects.map(
      ({ metadata }) => metadata.name ?? ""
    );
    graph.listReads[kind] += 1;
  }
};

/**
 * The group's data as far as it is known without calling a fixture: the
 * top reply when it is plain data, else what that function last resolved
 * to. Undefined for a failure, a function not called yet, or no stub.
 */
export const knownData = <Group extends AgenticReadGroup>(
  group: Group
): AgenticReads[Group]["data"] | undefined => {
  const top = graph.layers[group]?.find((layer) => layer.kind === "reply");
  if (top?.kind !== "reply") return undefined;
  if (typeof top.reply === "function") {
    return graph.resolved.get(top) as AgenticReads[Group]["data"] | undefined;
  }
  return literalData(group);
};

/**
 * Settles once every fixture function of `groups` being answered has: a
 * join read at the same time as its primary read (application names) then
 * knows what the primary read served.
 */
export const settled = async (...groups: AgenticReadGroup[]) => {
  const pending = () =>
    groups.flatMap((group) => [...(graph.inFlight.get(group) ?? [])]);
  for (let calls = pending(); calls.length > 0; calls = pending()) {
    await Promise.allSettled(calls);
  }
};
