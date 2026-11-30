/**
 * A scripted Hub for the agentic REST tests: MSW answers each request from a
 * route table and records it, so a test asserts the requests the REST layer
 * sends and sees the real axios error path. The objects are the agentic
 * controller's own defaults and samples (the adapters' fixtures).
 */
import * as fs from "fs";
import * as path from "path";

import * as yaml from "js-yaml";
import { type DefaultBodyType, rest } from "msw";

import type * as Crd from "@app/api/agentic/contract";
import { server } from "@mocks/server";

const FIXTURES = path.join(
  __dirname,
  "../../../../agentic/adapters/__fixtures__/agentic-controller-369070c6"
);

interface KubeObject {
  kind: string;
  metadata: Crd.ObjectMeta;
}

interface Kinds {
  Agent: Crd.AgentResource;
  Gateway: Crd.Gateway;
  SkillCard: Crd.SkillCard;
  SkillCollection: Crd.SkillCollection;
}

const objects: KubeObject[] = ["defaults", "samples"].flatMap((folder) =>
  fs
    .readdirSync(path.join(FIXTURES, folder))
    .filter((file) => file.endsWith(".yaml"))
    .sort()
    .flatMap((file) =>
      yaml.loadAll(fs.readFileSync(path.join(FIXTURES, folder, file), "utf8"))
    )
    .filter(
      (o): o is KubeObject =>
        typeof o === "object" && o !== null && "kind" in o && "metadata" in o
    )
);

/** A controller object by kind and name, as a single GET answers it. */
export const controllerObject = <K extends keyof Kinds>(
  kind: K,
  name: string
): Kinds[K] => {
  const found = objects.find(
    (o) => o.kind === kind && o.metadata.name === name
  );
  if (found == null) throw new Error(`no ${kind} ${name} in the fixtures`);
  const { metadata, spec, status } = found as unknown as Kinds[K] & {
    status?: unknown;
  };
  return JSON.parse(JSON.stringify({ metadata, spec, status })) as Kinds[K];
};

export interface HubRequest {
  method: string;
  path: string;
  query: string;
  body: unknown;
}

const REPLY = Symbol("reply");

interface Reply {
  [REPLY]: true;
  status: number;
  body?: unknown;
}

/** A route answer other than 200 with a JSON body. */
export const hubReply = (status: number, body?: unknown): Reply => ({
  [REPLY]: true,
  status,
  body,
});

const isReply = (value: unknown): value is Reply =>
  typeof value === "object" && value !== null && REPLY in value;

/**
 * Serves `routes`, keyed `"<METHOD> <path>"` (the query is not part of the
 * key), each a 200 JSON body or a `hubReply`. Unrouted requests answer as
 * the Hub does: GET 404, POST 201 echoing the body, PUT and DELETE 204.
 * Returns the requests in order.
 */
export const serveHub = (routes: Record<string, unknown>) => {
  const requests: HubRequest[] = [];
  server.use(
    rest.all("*/hub/*", async (req, res, ctx) => {
      const text = await req.text();
      let body: unknown = text === "" ? undefined : text;
      try {
        body = text === "" ? undefined : JSON.parse(text);
      } catch {
        // not JSON: keep the text
      }
      const { pathname, search } = req.url;
      requests.push({
        method: req.method,
        path: pathname,
        query: search,
        body,
      });
      const key = `${req.method} ${pathname}`;
      if (key in routes) {
        const answer = routes[key];
        if (isReply(answer)) {
          return answer.body === undefined
            ? res(ctx.status(answer.status))
            : res(
                ctx.status(answer.status),
                ctx.json(answer.body as DefaultBodyType)
              );
        }
        return res(ctx.json(answer as DefaultBodyType));
      }
      switch (req.method) {
        case "GET":
          return res(ctx.status(404), ctx.json({ error: "not found" }));
        case "POST":
          return res(ctx.status(201), ctx.json(body as DefaultBodyType));
        default:
          return res(ctx.status(204));
      }
    })
  );
  return requests;
};

/** The writes among `requests`, as `"<METHOD> <path>"`. */
export const writesOf = (requests: HubRequest[]) =>
  requests
    .filter(({ method }) => method !== "GET")
    .map(({ method, path }) => `${method} ${path}`);
