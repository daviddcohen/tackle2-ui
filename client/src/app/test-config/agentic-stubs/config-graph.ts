/**
 * The configuration plane's fixture state for the current test. Skills,
 * Skill collections, Models, Providers and Agents are Hub resources that
 * reference each other by name, and one domain read is several Hub reads
 * (an Agent's skill names come from the SkillCards list). So their stubs do
 * not serve one route per group: every group's fixtures go into this graph,
 * and the Hub routes (`config-reads.ts`, `config-writes.ts`) answer from it.
 *
 * - `layers`: per read group, what `stubAgentic`, `stubAgenticError` and
 *   `stubAgenticPending` set, newest first (a later call overrides an
 *   earlier one; a pending layer holds, then defers to the layer below).
 * - `served`: the Hub objects last served, by kind and name, and the order
 *   of the last list: a write is decoded against what the app read before
 *   it (the REST layer reads before every write).
 * - `created`: objects created by recorded writes, readable by name.
 * - `recorded`: the write groups the test records (`recordAgenticWrites`).
 *
 * Reset after each test.
 */
import { betweenTests } from "./held";
import type { AgenticReadGroup, AgenticReads } from "./read-routes";
import { AgenticError, type AgenticReply, resolveReply } from "./replies";

/** The read groups served from Hub resources. */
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

/** The write groups whose operations are Hub resource writes. */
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

type GroupReply<Group extends ConfigReadGroup> = AgenticReply<
  AgenticReads[Group]["data"],
  AgenticReads[Group]["request"]
>;

type Layer =
  | { kind: "reply"; reply: GroupReply<ConfigReadGroup> }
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

interface Graph {
  layers: Partial<Record<ConfigReadGroup, Layer[]>>;
  served: Record<ConfigKind, Map<string, HubObject>>;
  servedOrder: Record<ConfigKind, string[]>;
  /** Lists served per kind: a new list read starts a new fan-out. */
  listReads: Record<ConfigKind, number>;
  created: Record<ConfigKind, Map<string, HubObject>>;
  /** The recorded write groups: each operation's reply and payloads. */
  recorded: Map<ConfigWriteGroup, ConfigRecording>;
  /** Skill writes whose associations later requests fill in, by card. */
  skillWrites: Map<string, SkillWrite>;
  /** Fan-out operations being rebuilt, by operation and key. */
  fanOuts: Map<string, FanOut>;
}

export interface ConfigRecording {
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

const emptyGraph = (): Graph => ({
  layers: {},
  served: kinds(() => new Map()),
  servedOrder: kinds(() => []),
  listReads: kinds(() => 0),
  created: kinds(() => new Map()),
  recorded: new Map(),
  skillWrites: new Map(),
  fanOuts: new Map(),
});

let graph = emptyGraph();

if (typeof afterEach === "function") {
  afterEach(() => {
    graph = emptyGraph();
  });
}

export const currentGraph = () => graph;

/** Puts a reply on top of a group's layers. */
export const pushReply = <Group extends ConfigReadGroup>(
  group: Group,
  reply: GroupReply<Group>
) => {
  graph.layers[group] = [
    { kind: "reply", reply: reply as GroupReply<ConfigReadGroup> },
    ...(graph.layers[group] ?? []),
  ];
};

/** Puts a hold on top of a group's layers. */
export const pushPending = (
  group: ConfigReadGroup,
  released: Promise<void>
) => {
  graph.layers[group] = [
    { kind: "pending", released },
    ...(graph.layers[group] ?? []),
  ];
};

/** No layer of the group answers: the group is not stubbed. */
export const NOT_STUBBED: unique symbol = Symbol("notStubbed");

/**
 * What the group's layers answer `request`: data, a failure, or
 * `NOT_STUBBED`. A pending layer holds until released, then defers to the
 * layer below; held past the end of the test, it answers 503.
 */
export const resolveGroup = async <Group extends ConfigReadGroup>(
  group: Group,
  request: AgenticReads[Group]["request"]
): Promise<AgenticReads[Group]["data"] | AgenticError | typeof NOT_STUBBED> => {
  for (const layer of graph.layers[group] ?? []) {
    if (layer.kind === "pending") {
      await layer.released;
      if (betweenTests()) return new AgenticError(503);
      continue;
    }
    return (await resolveReply(layer.reply as GroupReply<Group>, request)) as
      | AgenticReads[Group]["data"]
      | AgenticError;
  }
  return NOT_STUBBED;
};

/**
 * The group's fixture as given, when its top reply is plain data: what
 * other groups' references are resolved against. A function or a failure is
 * not consulted (calling a fixture function outside its own reads would
 * change what a test counts).
 */
export const literalData = <Group extends ConfigReadGroup>(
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

/** True when the test stubbed any configuration read. */
export const anyConfigStubbed = () =>
  Object.values(graph.layers).some((layers) => layers.length > 0);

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
