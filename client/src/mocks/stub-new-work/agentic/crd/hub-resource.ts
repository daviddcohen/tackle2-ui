/**
 * Hub semantics for one agentic resource collection (`/hub/agentic/<plural>`),
 * as the real Hub answers (tackle2-hub `internal/api/agentic.go`, verified
 * against a running Hub in realhub/smoke-result.txt):
 *
 * - GET list: 200 with every item, each with `kind` and `apiVersion`. Agents
 *   and workflows take `?filter=managed:true|false`; another value is 400.
 * - GET one: 200 without `kind` and `apiVersion`; 404 when unknown.
 * - POST: 201 with the created resource. The name must be an RFC 1123
 *   subdomain and unused; otherwise 500 with the Kubernetes message (the Hub
 *   does not map Invalid or AlreadyExists to 4xx).
 * - PUT: 204, no body. Only `spec` is copied onto the stored resource and it
 *   replaces the stored spec wholesale; metadata changes (a rename, labels,
 *   annotations) are dropped. 404 when unknown.
 * - DELETE: 204, also when unknown, and also while other resources reference
 *   it: the Hub has no in-use protection, so those references stay. The
 *   pages' usage checks are what guard a delete.
 * - Bodies are decoded strictly: a field the resource does not have is 400
 *   `json: unknown field "x"` (matched case-insensitively, as Go does), at
 *   the top level, in `spec` and in the items of the spec lists a kind
 *   names (`specItemFields`: a workflow's `stages`). Proposed fields are
 *   accepted only while the proposed contract is served
 *   (`agentic-proposed`).
 * - Errors are `{ "error": message }`.
 *
 * The mock world applies to reads as everywhere in the agentic mock: an
 * `apiError` world answers 503, a `loading` world delays reads by 10 s, and
 * the `initial` scenario hides seeded resources.
 *
 * Where the mock still differs from the Hub (a test against the mock does
 * not catch a client that depends on these):
 *
 * - A write goes through the store's domain model, and a read encodes that
 *   model. A spec field the model does not hold follows the body only when
 *   the kind keeps it (`keptSpecFields`: an Agent's `image`, `gitConfig`
 *   and `execution`, a SkillCard's `tags` and `version`, a
 *   SkillCollection's `version` and `type`, a workflow's `guide` and
 *   `params`). Nested fields are not kept: a workflow stage's `execution`
 *   reads back as its `mode` only, a Gateway's `credentialRef` as
 *   `{name}-credentials` and its `model.contextWindow` as the default,
 *   whatever the body sent or left out.
 * - Nested objects other than the listed spec lists (`execution`,
 *   `gitConfig`, a Gateway's `model`, `params` items) are not decoded
 *   strictly, and the CRD's schema (required fields, enums, CEL rules) is
 *   checked only as far as the catalog validates.
 * - The catalog refuses what the Hub accepts: a display name another
 *   resource of the kind already has (a 500 with the catalog's message),
 *   and a reference to a resource that does not exist (a stage's or test
 *   run's Agent, an Agent's Model, a Model's Provider: 400). Its refusals
 *   carry the catalog's messages, not Kubernetes Invalid ones.
 * - There is no controller: `status` is computed on read from the mock's
 *   own state and world, `metadata.generation`, `resourceVersion` and
 *   `uid` are absent (but on a stage AgentRun), and a write is seen by
 *   the next read.
 */
import {
  DefaultBodyType,
  PathParams,
  ResponseComposition,
  RestContext,
  RestHandler,
  RestRequest,
  rest,
} from "msw";

import type { ObjectMeta } from "@app/api/agentic/contract";
import { RESOURCE_NAME_PATTERN } from "@app/api/agentic/contract";

import { EntityKind, MockHttpError, db, isSeeded } from "../db";
import { getMockWorld } from "../mock-world";

export type Req = RestRequest<DefaultBodyType, PathParams>;
export type Res = ResponseComposition<DefaultBodyType>;

export const API_VERSION = "konveyor.io/v1alpha1";
export const LOADING_DELAY_MS = 10000;
export const UNAVAILABLE_MESSAGE = "The agentic API dependency is unavailable.";

/** A konveyor.io object as the Hub serves it. */
export interface CrdObject {
  apiVersion?: string;
  kind?: string;
  metadata: ObjectMeta;
  spec: object;
  status?: object;
}

/** The fields of one item of a list spec field, as the decoder checks them. */
export interface SpecItemFields {
  fields: readonly string[];
  /** Proposed item fields (`api/agentic/proposed.ts`). */
  proposed?: readonly string[];
}

/** What a resource collection is, for its messages and its decoder. */
export interface HubResourceKind {
  /** The CRD kind, as Invalid messages name it: `Agent`. */
  kind: string;
  /** The CRD resource, as NotFound and AlreadyExists name it: `agents`. */
  plural: string;
  /** Every spec field the CRD has (the strict decoder's list). */
  specFields: readonly string[];
  /** Proposed spec fields (`api/agentic/proposed.ts`). */
  proposedSpecFields?: readonly string[];
  /**
   * Spec fields that hold a list of objects, with the fields of an item:
   * the strict decoder checks each item too (`stages` of a workflow).
   */
  specItemFields?: Readonly<Record<string, SpecItemFields>>;
  /**
   * Spec fields the store's domain model does not hold. The collection
   * keeps what the last write sent for them and serves that over the
   * store's encoding, so a write that leaves one out loses it, as on the
   * Hub. A resource nobody wrote serves the store's encoding.
   */
  keptSpecFields?: readonly string[];
  /** The list takes `?filter=managed:` (agents and workflows only). */
  managedFilter?: boolean;
  /** Labels the Hub adds on create. */
  createLabels?: Readonly<Record<string, string>>;
  /** In the `initial` scenario, hide the seeded entities of this kind. */
  seededKind?: EntityKind;
}

/**
 * The store behind a collection, in CRD terms. Writes get a decoded,
 * checked body; they throw `MockHttpError` to refuse (400 and 404 keep
 * their status, any other becomes a 500 as Kubernetes errors do).
 */
export interface HubResourceStore<Resource extends CrdObject> {
  list(): Resource[];
  get(name: string): Resource | undefined;
  /** Creates `resource` (its name is checked and unused); returns it as stored. */
  create(resource: Resource): Resource;
  /** Replaces the spec of the existing resource `name`. */
  replaceSpec(name: string, spec: Resource["spec"]): void;
  /** Deletes the existing resource `name`. */
  remove(name: string): void;
}

export interface HubResourceOptions {
  /** The proposed contract is served: proposed spec fields are accepted. */
  proposed: boolean;
}

export const hubError = (
  res: Res,
  ctx: RestContext,
  status: number,
  message: string
) => res(ctx.status(status), ctx.json({ error: message }));

/** A refusal from a store, as the Hub would answer it. */
export const storeFailure = (res: Res, ctx: RestContext, error: unknown) => {
  if (error instanceof MockHttpError) {
    const status = [400, 404].includes(error.status) ? error.status : 500;
    return hubError(res, ctx, status, error.message);
  }
  throw error;
};

/**
 * A read with the mock world applied: `apiError` answers 503 and `loading`
 * delays the answer. `answer` returns the body, or throws `MockHttpError`.
 */
export const worldRead =
  (answer: (req: Req) => DefaultBodyType) =>
  async (req: Req, res: Res, ctx: RestContext) => {
    const world = getMockWorld();
    if (world.apiError) return hubError(res, ctx, 503, UNAVAILABLE_MESSAGE);
    try {
      const body = answer(req);
      return res(
        ...(world.loading ? [ctx.delay(LOADING_DELAY_MS)] : []),
        ctx.status(200),
        ctx.json(body)
      );
    } catch (error) {
      return storeFailure(res, ctx, error);
    }
  };

/** A write: `apply` returns the reply (status and optional body). */
export const hubWrite =
  (apply: (req: Req) => Promise<{ status: number; body?: DefaultBodyType }>) =>
  async (req: Req, res: Res, ctx: RestContext) => {
    try {
      const { status, body } = await apply(req);
      return body === undefined
        ? res(ctx.status(status))
        : res(ctx.status(status), ctx.json(body));
    } catch (error) {
      return storeFailure(res, ctx, error);
    }
  };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value != null && typeof value === "object" && !Array.isArray(value);

const unknownField = (field: string) =>
  new MockHttpError(400, `json: unknown field "${field}"`);

/** The Go decoder's check: every key is one of `known`, ignoring case. */
const assertKnownFields = (body: Record<string, unknown>, known: string[]) => {
  const allowed = new Set(known.map((field) => field.toLowerCase()));
  const extra = Object.keys(body).find(
    (field) => !allowed.has(field.toLowerCase())
  );
  if (extra != null) throw unknownField(extra);
};

/** Go matches field names case-insensitively: store them in CRD case. */
const canonicalFields = (
  body: Record<string, unknown>,
  known: string[]
): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(body).map(([field, value]) => [
      known.find((name) => name.toLowerCase() === field.toLowerCase()) ?? field,
      value,
    ])
  );

const readBody = async (req: Req): Promise<Record<string, unknown>> => {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    throw new MockHttpError(400, "invalid character in the request body");
  }
  if (!isRecord(body)) {
    throw new MockHttpError(400, "json: cannot unmarshal into an object");
  }
  return body;
};

const TOP_LEVEL_FIELDS = ["apiVersion", "kind", "metadata", "spec", "status"];

/** Decodes a write body strictly, into `{ metadata, spec }`. */
const decodeResource = async <Resource extends CrdObject>(
  req: Req,
  kind: HubResourceKind,
  options: HubResourceOptions
): Promise<Resource> => {
  const body = await readBody(req);
  assertKnownFields(body, TOP_LEVEL_FIELDS);
  const { metadata = {}, spec = {} } = canonicalFields(
    body,
    TOP_LEVEL_FIELDS
  ) as { metadata?: unknown; spec?: unknown };
  if (!isRecord(metadata) || !isRecord(spec)) {
    throw new MockHttpError(400, "json: metadata and spec must be objects");
  }
  const specFields = [
    ...kind.specFields,
    ...(options.proposed ? (kind.proposedSpecFields ?? []) : []),
  ];
  assertKnownFields(spec, specFields);
  const decoded = canonicalFields(spec, specFields);
  Object.entries(kind.specItemFields ?? {}).forEach(([field, item]) => {
    const items = decoded[field];
    if (!Array.isArray(items)) return;
    const itemFields = [
      ...item.fields,
      ...(options.proposed ? (item.proposed ?? []) : []),
    ];
    decoded[field] = items.map((value: unknown) => {
      if (!isRecord(value)) return value;
      assertKnownFields(value, itemFields);
      return canonicalFields(value, itemFields);
    });
  });
  return { metadata: metadata as ObjectMeta, spec: decoded } as Resource;
};

const notFoundMessage = (kind: HubResourceKind, name: string) =>
  `${kind.plural}.konveyor.io "${name}" not found`;

/** In the `initial` scenario, seeded resources do not exist. */
const isHidden = (kind: HubResourceKind, name: string) =>
  kind.seededKind != null &&
  getMockWorld().scenario === "initial" &&
  isSeeded(kind.seededKind, name);

const MANAGED_LABEL = "konveyor.io/managed";

const managedFilter = (req: Req, kind: HubResourceKind) => {
  const filter = req.url.searchParams.get("filter");
  if (filter == null || !kind.managedFilter) return undefined;
  const match = /^managed:(.*)$/.exec(filter);
  if (match == null || !["true", "false"].includes(match[1])) {
    throw new MockHttpError(400, "(managed) filter must be a boolean.");
  }
  return match[1] === "true";
};

const withoutTypeMeta = <Resource extends CrdObject>({
  apiVersion: _apiVersion,
  kind: _kind,
  ...rest
}: Resource) => rest;

/** The MSW handlers of one collection at `path`. */
export const hubResourceHandlers = <Resource extends CrdObject>(
  path: string,
  kind: HubResourceKind,
  store: HubResourceStore<Resource>,
  options: HubResourceOptions
): RestHandler[] => {
  const keptKey = (name: string) => `${kind.plural}/${name}`;
  const kept = kind.keptSpecFields ?? [];
  /** Records what a write sent for the kept spec fields. */
  const keep = (name: string, spec: object) => {
    if (kept.length === 0) return;
    db.keptSpecs.set(
      keptKey(name),
      Object.fromEntries(
        Object.entries(spec).filter(([field]) => kept.includes(field))
      )
    );
  };
  /** The resource with the kept spec fields its last write sent. */
  const served = (resource: Resource): Resource => {
    const written = db.keptSpecs.get(keptKey(resource.metadata.name ?? ""));
    if (written == null) return resource;
    return {
      ...resource,
      spec: {
        ...Object.fromEntries(
          Object.entries(resource.spec).filter(
            ([field]) => !kept.includes(field)
          )
        ),
        ...written,
      },
    };
  };
  const find = (name: string) => {
    const item = isHidden(kind, name) ? undefined : store.get(name);
    return item != null ? served(item) : undefined;
  };
  return [
    rest.get(
      path,
      worldRead((req) => {
        const managed = managedFilter(req, kind);
        return store
          .list()
          .filter(({ metadata }) => !isHidden(kind, metadata.name ?? ""))
          .filter(
            ({ metadata }) =>
              managed == null ||
              (metadata.labels?.[MANAGED_LABEL] === "true") === managed
          )
          .map((item) => ({
            ...served(item),
            kind: kind.kind,
            apiVersion: API_VERSION,
          }));
      })
    ),
    rest.get(
      `${path}/:name`,
      worldRead((req) => {
        const name = String(req.params.name);
        const item = find(name);
        if (item == null) {
          throw new MockHttpError(404, notFoundMessage(kind, name));
        }
        return withoutTypeMeta(item);
      })
    ),
    rest.post(
      path,
      hubWrite(async (req) => {
        const resource = await decodeResource<Resource>(req, kind, options);
        const name = resource.metadata.name ?? "";
        if (!RESOURCE_NAME_PATTERN.test(name) || name.length > 253) {
          throw new MockHttpError(
            500,
            `${kind.kind}.konveyor.io "${name}" is invalid: metadata.name: Invalid value: "${name}": a lowercase RFC 1123 subdomain must consist of lower case alphanumeric characters, '-' or '.', and must start and end with an alphanumeric character`
          );
        }
        if (store.get(name) != null) {
          throw new MockHttpError(
            500,
            `${kind.plural}.konveyor.io "${name}" already exists`
          );
        }
        const created = store.create({
          ...resource,
          metadata: {
            ...resource.metadata,
            labels: { ...resource.metadata.labels, ...kind.createLabels },
          },
        });
        keep(name, resource.spec);
        return { status: 201, body: served(created) };
      })
    ),
    rest.put(
      `${path}/:name`,
      hubWrite(async (req) => {
        const name = String(req.params.name);
        const resource = await decodeResource<Resource>(req, kind, options);
        if (find(name) == null) {
          throw new MockHttpError(404, notFoundMessage(kind, name));
        }
        store.replaceSpec(name, resource.spec);
        keep(name, resource.spec);
        return { status: 204 };
      })
    ),
    rest.delete(
      `${path}/:name`,
      hubWrite(async (req) => {
        const name = String(req.params.name);
        if (find(name) != null) {
          store.remove(name);
          db.keptSpecs.delete(keptKey(name));
        }
        return { status: 204 };
      })
    ),
  ];
};
