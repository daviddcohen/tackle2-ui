/**
 * The Hub semantics of one resource collection, driven over MSW with axios
 * as the REST layer sends them.
 */
import axios, { isAxiosError } from "axios";

import { server } from "@mocks/server";

import { MockHttpError } from "../db";
import { setMockWorld } from "../mock-world";

import {
  API_VERSION,
  CrdObject,
  HubResourceKind,
  HubResourceStore,
  hubResourceHandlers,
} from "./hub-resource";

const PATH = "/hub/agentic/widgets";

interface Widget extends CrdObject {
  spec: {
    size?: number;
    colour?: string;
    shade?: string;
    parts?: { size?: number; label?: string }[];
  };
}

const KIND: HubResourceKind = {
  kind: "Widget",
  plural: "widgets",
  specFields: ["size", "colour", "parts"],
  proposedSpecFields: ["shade"],
  specItemFields: { parts: { fields: ["size"], proposed: ["label"] } },
  managedFilter: true,
  createLabels: { "konveyor.io/managed": "true" },
};

const memoryStore = (seed: Widget[]) => {
  let items = seed.map((item) => JSON.parse(JSON.stringify(item)) as Widget);
  const store: HubResourceStore<Widget> = {
    list: () => items,
    get: (name) => items.find(({ metadata }) => metadata.name === name),
    create: (resource) => {
      items.push(resource);
      return resource;
    },
    replaceSpec: (name, spec) => {
      const item = store.get(name);
      if (item != null) item.spec = spec;
    },
    remove: (name) => {
      if (name === "pinned") {
        throw new MockHttpError(409, "Widget pinned is in use.");
      }
      items = items.filter(({ metadata }) => metadata.name !== name);
    },
  };
  return store;
};

const seed: Widget[] = [
  {
    metadata: { name: "small", labels: { "konveyor.io/managed": "true" } },
    spec: { size: 1 },
  },
  { metadata: { name: "pinned" }, spec: { size: 2 } },
];

let store: HubResourceStore<Widget>;

const use = (proposed = false) => {
  store = memoryStore(seed);
  server.use(...hubResourceHandlers(PATH, KIND, store, { proposed }));
};

const failure = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    if (isAxiosError(error)) {
      return {
        status: error.response?.status,
        error: (error.response?.data as { error?: string })?.error,
      };
    }
    throw error;
  }
  throw new Error("the request succeeded");
};

beforeEach(() => {
  setMockWorld({ scenario: "configured" });
  use();
});

afterEach(() => setMockWorld());

describe("reads", () => {
  it("lists with type meta and reads one without it", async () => {
    const { data: list } = await axios.get<Widget[]>(PATH);
    expect(list.map(({ kind, apiVersion }) => [kind, apiVersion])).toEqual([
      ["Widget", API_VERSION],
      ["Widget", API_VERSION],
    ]);
    const { data: one } = await axios.get<Widget>(`${PATH}/small`);
    expect(one).toEqual(seed[0]);
  });

  it("filters on the managed label and refuses a filter that is not a boolean", async () => {
    const managed = await axios.get<Widget[]>(PATH, {
      params: { filter: "managed:true" },
    });
    expect(managed.data.map(({ metadata }) => metadata.name)).toEqual([
      "small",
    ]);
    const unmanaged = await axios.get<Widget[]>(PATH, {
      params: { filter: "managed:false" },
    });
    expect(unmanaged.data.map(({ metadata }) => metadata.name)).toEqual([
      "pinned",
    ]);
    expect(
      await failure(axios.get(PATH, { params: { filter: "managed:maybe" } }))
    ).toMatchObject({ status: 400 });
  });

  it("answers 404 with the Kubernetes message for an unknown name", async () => {
    expect(await failure(axios.get(`${PATH}/nope`))).toEqual({
      status: 404,
      error: 'widgets.konveyor.io "nope" not found',
    });
  });

  it("answers 503 in the apiError world", async () => {
    setMockWorld({ scenario: "configured", apiError: true });
    expect(await failure(axios.get(PATH))).toMatchObject({ status: 503 });
  });
});

describe("create", () => {
  it("answers 201, keeps annotations and adds the create labels", async () => {
    const { status, data } = await axios.post<Widget>(PATH, {
      metadata: {
        name: "large",
        annotations: { "konveyor.io/display-name": "Large" },
      },
      spec: { size: 3 },
    });
    expect(status).toBe(201);
    expect(data.metadata).toEqual({
      name: "large",
      annotations: { "konveyor.io/display-name": "Large" },
      labels: { "konveyor.io/managed": "true" },
    });
  });

  it("answers AlreadyExists and an invalid name as 500 Kubernetes messages", async () => {
    expect(
      await failure(axios.post(PATH, { metadata: { name: "small" }, spec: {} }))
    ).toEqual({
      status: 500,
      error: 'widgets.konveyor.io "small" already exists',
    });
    const invalid = await failure(
      axios.post(PATH, { metadata: { name: "Big_One" }, spec: {} })
    );
    expect(invalid.status).toBe(500);
    expect(invalid.error).toMatch(
      /^Widget\.konveyor\.io "Big_One" is invalid: metadata\.name: Invalid value/
    );
  });

  it("decodes strictly, case-insensitively, and accepts proposed fields only when served", async () => {
    expect(
      await failure(
        axios.post(PATH, { metadata: { name: "x" }, spec: { shade: "dark" } })
      )
    ).toEqual({ status: 400, error: 'json: unknown field "shade"' });
    expect(
      await failure(axios.post(PATH, { metadata: { name: "x" }, extra: 1 }))
    ).toEqual({ status: 400, error: 'json: unknown field "extra"' });

    await axios.post(PATH, {
      metadata: { name: "x" },
      spec: { Colour: "red" },
    });
    expect(store.get("x")?.spec).toEqual({ colour: "red" });

    use(true);
    await axios.post(PATH, {
      metadata: { name: "y" },
      spec: { shade: "dark" },
    });
    expect(store.get("y")?.spec).toEqual({ shade: "dark" });
  });

  it("decodes the items of a listed spec list strictly, with their proposed fields only when served", async () => {
    const post = (name: string, part: object) =>
      axios.post(PATH, { metadata: { name }, spec: { parts: [part] } });
    expect(await failure(post("x", { label: "left" }))).toEqual({
      status: 400,
      error: 'json: unknown field "label"',
    });
    expect(await failure(post("x", { weight: 3 }))).toEqual({
      status: 400,
      error: 'json: unknown field "weight"',
    });
    await post("x", { Size: 2 });
    expect(store.get("x")?.spec).toEqual({ parts: [{ size: 2 }] });

    use(true);
    await post("y", { size: 1, label: "left" });
    expect(store.get("y")?.spec).toEqual({
      parts: [{ size: 1, label: "left" }],
    });
    expect(await failure(post("z", { weight: 3 }))).toMatchObject({
      status: 400,
    });
  });
});

describe("update and delete", () => {
  it("replaces only the spec and answers 204; a rename is dropped", async () => {
    const { status, data } = await axios.put(`${PATH}/small`, {
      metadata: { name: "renamed", labels: {} },
      spec: { colour: "blue" },
    });
    expect(status).toBe(204);
    expect(data).toBeFalsy();
    expect(store.get("small")).toEqual({
      metadata: { name: "small", labels: { "konveyor.io/managed": "true" } },
      spec: { colour: "blue" },
    });
    expect(store.get("renamed")).toBeUndefined();
  });

  it("answers 404 for an update of an unknown name", async () => {
    expect(
      await failure(axios.put(`${PATH}/nope`, { metadata: {}, spec: {} }))
    ).toMatchObject({ status: 404 });
  });

  it("answers 204 for a delete, also of an unknown name", async () => {
    expect((await axios.delete(`${PATH}/small`)).status).toBe(204);
    expect(store.get("small")).toBeUndefined();
    expect((await axios.delete(`${PATH}/nope`)).status).toBe(204);
  });

  it("answers a store refusal as a 500 with its message", async () => {
    expect(await failure(axios.delete(`${PATH}/pinned`))).toEqual({
      status: 500,
      error: "Widget pinned is in use.",
    });
  });
});
