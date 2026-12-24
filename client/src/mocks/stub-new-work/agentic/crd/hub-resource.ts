/**
 * One agentic resource collection (`/hub/agentic/<plural>`), answered as the
 * Hub does (tackle2-hub `internal/api/agentic.go`). What may surprise:
 *
 * - List items carry `kind` and `apiVersion`; a single resource does not.
 * - PUT replaces the whole `spec` and drops metadata changes, but for a kind's
 *   proposed labels (`proposedUpdateLabels`).
 * - A name that exists, and a name or spec that Kubernetes refuses, are a 500
 *   with the Kubernetes message, not a 4xx.
 * - DELETE is a 204, also when the name is unknown or still in use.
 * - An unknown field is a 400. Proposed fields are known only while the
 *   proposed contract is served (`agentic-proposed`).
 *
 * Where the mock differs, a test against it proves nothing about the Hub:
 *
 * - Nothing is refused for the caller's role, and no write meets a conflict.
 * - There is no controller: `status` is computed on read, is there at once, and
 *   does not look at what the resource refers to. A workflow that names a
 *   missing Agent is not reported as not ready.
 * - Deleting a stage AgentRun changes nothing. On a Hub it is gone, and its
 *   workflow run fails if that stage was running.
 * - A long stage AgentRun name is cut without the controller's hash suffix:
 *   read it from `status.stages[].agentRunName`.
 * - Of the metadata, a create keeps only the name, the display name and a
 *   workflow run's labels.
 * - Nested objects are not decoded strictly, but for the lists in
 *   `specItemFields`, and CRD defaults are not filled in. `crd-schema.ts` says
 *   which of the CRD's checks are made.
 */
import type { JsonBodyType, PathParams } from "msw";
import { type HttpHandler, HttpResponse, http } from "msw/http";
import { delay } from "msw/utils/delay";

import type { ObjectMeta } from "@app/api/agentic/contract";
import { RESOURCE_NAME_PATTERN } from "@app/api/agentic/contract";

import { EntityKind, MockHttpError, db, isSeeded } from "../db";
import { getMockWorld } from "../mock-world";

import { generateResourceName } from "./generated-names";

/** What a resolver reads of a request. */
export interface Req {
  request: Request;
  params: PathParams;
}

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
   * Spec fields the server fills, of a resource as it is served: a read
   * takes them from the store. Every other field is served as the last
   * write sent it, so a write that leaves one out, or a part of one, loses
   * it, as on the Hub. A resource nobody wrote serves the store's encoding.
   */
  filledSpecFields?: (
    resource: CrdObject,
    options: HubResourceOptions
  ) => readonly string[];
  /** The spec the Hub stores of a resource it creates: what it adds to it. */
  createSpec?: (spec: object) => object;
  /**
   * What the CRD refuses of a resource, in the API server's words
   * (`crd-schema.ts`); none for a proposed kind, which has no CRD yet.
   */
  specCauses?: (resource: CrdObject, options: HubResourceOptions) => string[];
  /** The list takes `?filter=managed:` (agents and workflows only). */
  managedFilter?: boolean;
  /** Labels the Hub adds on create. */
  createLabels?: Readonly<Record<string, string>>;
  /**
   * Proposed labels a PUT copies from the request's metadata while the
   * proposed contract is served (a Gateway's `konveyor.io/provider`); a PUT
   * without one keeps the stored label. The Hub itself copies only `spec`.
   */
  proposedUpdateLabels?: readonly string[];
  /** In the `initial` scenario, hide the seeded entities of this kind. */
  seededKind?: EntityKind;
}

/**
 * The store behind a collection, in CRD terms. Writes get a decoded,
 * checked body; they throw `MockHttpError` to refuse (400 and 404 keep
 * their status, as a lookup's 503 does; any other becomes a 500 as
 * Kubernetes errors do).
 */
export interface HubResourceStore<Resource extends CrdObject> {
  list(): Resource[];
  get(name: string): Resource | undefined;
  /** Creates `resource` (its name is checked and unused); returns it as stored. */
  create(resource: Resource): Resource;
  /**
   * Replaces the spec of the existing resource `name`, with the proposed
   * labels the PUT carried (`proposedUpdateLabels`).
   */
  replaceSpec(
    name: string,
    spec: Resource["spec"],
    labels?: Record<string, string>
  ): void;
  /** Deletes the existing resource `name`. */
  remove(name: string): void;
}

export interface HubResourceOptions {
  /** The proposed contract is served: proposed spec fields are accepted. */
  proposed: boolean;
}

export const hubError = (status: number, message: string) =>
  HttpResponse.json({ error: message }, { status });

/** A refusal from a store, as the Hub would answer it. */
export const storeFailure = (error: unknown) => {
  if (error instanceof MockHttpError) {
    const status = [400, 404, 503].includes(error.status) ? error.status : 500;
    return hubError(status, error.message);
  }
  throw error;
};

/**
 * A read with the mock world applied: `apiError` answers 503 and `loading`
 * delays the answer. `answer` returns the body, or throws `MockHttpError`.
 */
export const worldRead =
  (answer: (req: Req) => JsonBodyType) => async (req: Req) => {
    const world = getMockWorld();
    if (world.apiError) return hubError(503, UNAVAILABLE_MESSAGE);
    try {
      const body = answer(req);
      if (world.loading) await delay(LOADING_DELAY_MS);
      return HttpResponse.json(body);
    } catch (error) {
      return storeFailure(error);
    }
  };

/** A write: `apply` returns the reply (status and optional body). */
export const hubWrite =
  (apply: (req: Req) => Promise<{ status: number; body?: JsonBodyType }>) =>
  async (req: Req) => {
    try {
      const { status, body } = await apply(req);
      return body === undefined
        ? new HttpResponse(null, { status })
        : HttpResponse.json(body, { status });
    } catch (error) {
      return storeFailure(error);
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
    body = await req.request.json();
  } catch {
    throw new MockHttpError(400, "invalid character in the request body");
  }
  if (!isRecord(body)) {
    throw new MockHttpError(400, "json: cannot unmarshal into an object");
  }
  return body;
};

/**
 * Fields that hold their empty value: a run parameter's `value` and a
 * workflow's `stages` have no `omitempty` in Go, and a run's proposed
 * `targetProfile: null` means none.
 */
const KEPT_WHEN_EMPTY = ["value", "stages", "targetProfile"];

/**
 * A value as the Hub passes it on: it decodes a body into Go types, whose
 * optional fields leave an empty value out (`omitempty`).
 */
const withoutEmpty = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(withoutEmpty);
  if (!isRecord(value)) return value;
  return Object.fromEntries(
    Object.entries(value)
      .map(([field, item]) => [field, withoutEmpty(item)] as const)
      .filter(
        ([field, item]) =>
          KEPT_WHEN_EMPTY.includes(field) ||
          !(
            item == null ||
            item === "" ||
            item === false ||
            (Array.isArray(item) && item.length === 0)
          )
      )
  );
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
  return {
    metadata: metadata as ObjectMeta,
    spec: withoutEmpty(decoded),
  } as Resource;
};

/** Refuses with the API server's Invalid error when there are `causes`. */
const assertValid = (kind: HubResourceKind, name: string, causes: string[]) => {
  if (causes.length === 0) return;
  const cause = causes.length === 1 ? causes[0] : `[${causes.join(", ")}]`;
  throw new MockHttpError(
    500,
    `${kind.kind}.konveyor.io "${name}" is invalid: ${cause}`
  );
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
  const filter = new URL(req.request.url).searchParams.get("filter");
  if (filter == null || !kind.managedFilter) return undefined;
  const match = /^managed:(.*)$/.exec(filter);
  if (match == null || !["true", "false"].includes(match[1])) {
    throw new MockHttpError(400, "(managed) filter must be a boolean.");
  }
  return match[1] === "true";
};

/**
 * One object as the Hub answers it: its Kubernetes client clears the type of
 * a single object (a list's items keep theirs).
 */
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
): HttpHandler[] => {
  const writtenKey = (name: string) => `${kind.plural}/${name}`;
  /** Records the spec a write sent. */
  const keep = (name: string, spec: object) =>
    db.writtenSpecs.set(writtenKey(name), { ...spec });
  const proposedLabels = kind.proposedUpdateLabels ?? [];
  /**
   * The resource without the kind's proposed labels while the proposed
   * contract is not served: no client writes them to such a Hub (a Gateway's
   * `konveyor.io/provider` names a Provider resource it lacks).
   */
  const withServedLabels = (resource: Resource): Resource => {
    const labels = resource.metadata.labels;
    if (options.proposed || labels == null || proposedLabels.length === 0) {
      return resource;
    }
    return {
      ...resource,
      metadata: {
        ...resource.metadata,
        labels: Object.fromEntries(
          Object.entries(labels).filter(
            ([label]) => !proposedLabels.includes(label)
          )
        ),
      },
    };
  };
  /**
   * The resource without the kind's proposed spec fields, and without the
   * proposed fields of its spec lists' items, while the proposed contract
   * is not served: the CRD has none, and a write refuses them.
   */
  const withServedSpec = (resource: Resource): Resource => {
    if (options.proposed) return resource;
    const proposedFields = kind.proposedSpecFields ?? [];
    const withServedItems = (field: string, value: unknown) => {
      const proposedOfItem = kind.specItemFields?.[field]?.proposed ?? [];
      return Array.isArray(value) && proposedOfItem.length > 0
        ? value.map((item: unknown) =>
            isRecord(item)
              ? Object.fromEntries(
                  Object.entries(item).filter(
                    ([itemField]) => !proposedOfItem.includes(itemField)
                  )
                )
              : item
          )
        : value;
    };
    return {
      ...resource,
      spec: Object.fromEntries(
        Object.entries(resource.spec)
          .filter(([field]) => !proposedFields.includes(field))
          .map(([field, value]) => [field, withServedItems(field, value)])
      ),
    };
  };
  /**
   * The resource as a read serves it: its served labels and spec fields
   * (`withServedLabels`, `withServedSpec`), the spec being the one its last
   * write sent, with the fields the server fills (`filledSpecFields`).
   */
  const served = (stored: Resource): Resource => {
    const resource = withServedLabels(stored);
    const written = db.writtenSpecs.get(
      writtenKey(resource.metadata.name ?? "")
    );
    if (written == null) return withServedSpec(resource);
    const filled = kind.filledSpecFields?.(resource, options) ?? [];
    return withServedSpec({
      ...resource,
      spec: Object.fromEntries([
        ...Object.entries(written).filter(([field]) => !filled.includes(field)),
        ...Object.entries(resource.spec).filter(([field]) =>
          filled.includes(field)
        ),
      ]),
    });
  };
  const find = (name: string) => {
    const item = isHidden(kind, name) ? undefined : store.get(name);
    return item != null ? served(item) : undefined;
  };
  return [
    http.get(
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
    http.get(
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
    http.post(
      path,
      hubWrite(async (req) => {
        const decoded = await decodeResource<Resource>(req, kind, options);
        const { generateName, ...metadata } =
          withServedLabels(decoded).metadata;
        const name =
          metadata.name ||
          (generateName
            ? generateResourceName(
                generateName,
                (candidate) => store.get(candidate) != null
              )
            : undefined) ||
          "";
        if (generateName && !metadata.name && name === "") {
          throw new MockHttpError(
            500,
            `${kind.plural}.konveyor.io "${generateName}" already exists`
          );
        }
        const resource: Resource = {
          ...decoded,
          metadata: { ...metadata, name },
          spec: kind.createSpec?.(decoded.spec) ?? decoded.spec,
        };
        assertValid(kind, name, [
          ...(!RESOURCE_NAME_PATTERN.test(name) || name.length > 253
            ? [
                `metadata.name: Invalid value: "${name}": a lowercase RFC 1123 subdomain must consist of lower case alphanumeric characters, '-' or '.', and must start and end with an alphanumeric character`,
              ]
            : []),
          ...(kind.specCauses?.(resource, options) ?? []),
        ]);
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
        return { status: 201, body: withoutTypeMeta(served(created)) };
      })
    ),
    http.put(
      `${path}/:name`,
      hubWrite(async (req) => {
        const name = String(req.params.name);
        const current = find(name);
        if (current == null) {
          throw new MockHttpError(404, notFoundMessage(kind, name));
        }
        const resource = await decodeResource<Resource>(req, kind, options);
        const labels = Object.fromEntries(
          Object.entries(resource.metadata.labels ?? {}).filter(
            ([label]) =>
              options.proposed &&
              (kind.proposedUpdateLabels ?? []).includes(label)
          )
        );
        const metadata = {
          ...current.metadata,
          labels: { ...current.metadata.labels, ...labels },
        };
        assertValid(
          kind,
          name,
          kind.specCauses?.({ metadata, spec: resource.spec }, options) ?? []
        );
        store.replaceSpec(name, resource.spec, labels);
        keep(name, resource.spec);
        return { status: 204 };
      })
    ),
    http.delete(
      `${path}/:name`,
      hubWrite(async (req) => {
        const name = String(req.params.name);
        if (find(name) != null) {
          store.remove(name);
          db.writtenSpecs.delete(writtenKey(name));
        }
        return { status: 204 };
      })
    ),
  ];
};
