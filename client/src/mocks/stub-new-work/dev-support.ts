import { type HttpHandler, HttpResponse, http } from "msw/http";

import {
  type AnalysisProfile,
  type BusinessService,
  type Generator,
  type Identity,
  type New,
  type SettingTypes,
  type TagCategory,
  type TaskDashboard,
  type TaskQueue,
} from "@app/api/models";
import { hub } from "@app/api/rest";

export const mockGenerators: Generator[] = [
  {
    id: 1,
    kind: "generator",
    name: "Container build assets",
    description:
      "Generates a Containerfile and related container build configuration.",
  },
  {
    id: 2,
    kind: "generator",
    name: "OpenShift manifests",
    description:
      "Generates OpenShift deployment resources for the application.",
  },
];

export const mockAnalysisProfiles: AnalysisProfile[] = [
  {
    id: 1,
    name: "Java EE to Quarkus",
    description: "Analyzes Java EE applications that are targeting Quarkus.",
    mode: { withDeps: true },
    scope: { withKnownLibs: false, packages: {} },
    rules: { labels: {}, targets: [] },
  },
  {
    id: 2,
    name: "Spring Boot to Quarkus",
    description:
      "Analyzes Spring Boot applications that are targeting Quarkus.",
    mode: { withDeps: true },
    scope: { withKnownLibs: false, packages: {} },
    rules: { labels: {}, targets: [] },
  },
  {
    id: 3,
    name: "Java EE lift and shift",
    description:
      "Finds Java EE runtime and packaging constraints for containerization.",
    mode: { withDeps: true },
    scope: { withKnownLibs: false, packages: {} },
    rules: { labels: {}, targets: [] },
  },
  {
    id: 4,
    name: "Spring Boot 3 modernization",
    description:
      "Finds Java and Spring compatibility changes required by Spring Boot 3.",
    mode: { withDeps: true },
    scope: { withKnownLibs: false, packages: {} },
    rules: { labels: {}, targets: [] },
  },
  {
    id: 5,
    name: "Legacy Java runtime modernization",
    description: "Finds runtime and dependency changes required for Java 17.",
    mode: { withDeps: true },
    scope: { withKnownLibs: false, packages: {} },
    rules: { labels: {}, targets: [] },
  },
  {
    id: 6,
    name: ".NET Framework to .NET 8",
    description:
      "Finds .NET Framework APIs and packages unsupported by .NET 8.",
    mode: { withDeps: true },
    scope: { withKnownLibs: false, packages: {} },
    rules: { labels: {}, targets: [] },
  },
  {
    id: 7,
    name: ".NET lift and shift",
    description:
      "Finds Windows runtime and infrastructure dependencies that affect containerization.",
    mode: { withDeps: true },
    scope: { withKnownLibs: false, packages: {} },
    rules: { labels: {}, targets: [] },
  },
  {
    id: 8,
    name: "Node.js runtime modernization",
    description:
      "Finds Node.js runtime, package, and native module compatibility risks.",
    mode: { withDeps: true },
    scope: { withKnownLibs: false, packages: {} },
    rules: { labels: {}, targets: [] },
  },
];

const emptyTaskQueue: TaskQueue = {
  total: 0,
  ready: 0,
  postponed: 0,
  pending: 0,
  running: 0,
};

const tagCategories: TagCategory[] = [
  {
    id: 1,
    name: "Framework",
    tags: [
      { id: 1, name: "Java EE" },
      { id: 2, name: "Spring Boot" },
      { id: 3, name: "Legacy Java" },
      { id: 4, name: ".NET Framework" },
      { id: 5, name: "Node.js" },
    ],
  },
];

export const mockBusinessServices: BusinessService[] = [
  "Customer operations",
  "Policy operations",
  "Claims operations",
  "Commerce",
  "Billing",
  "Partner services",
  "Underwriting",
  "Document services",
  "Payments",
  "Branch banking",
  "Settlement",
  "Advisor services",
  "Risk management",
].map((name, index) => ({ id: index + 1, name }));

/**
 * Model provider credentials, offered by the Provider form: the API keys
 * the agentic fixtures' Providers reference (ids 601-604), and one of each
 * proposed cloud kind (605 for the Google Vertex AI Provider, 606 unused).
 */
const providerCredentials: Identity[] = [
  ...[
    "Anthropic production credential",
    "Azure OpenAI production credential",
    "Code model credential",
    "Internal model credential",
  ].map((name, index): Identity => ({
    id: 601 + index,
    kind: "bearer",
    name,
    description: "Model provider API key.",
  })),
  // Proposed identity kinds (`PROVIDER_CREDENTIALS` in
  // `@app/api/agentic/proposed`), which the Hub does not define yet.
  {
    id: 605,
    kind: "gcp-service-account" as Identity["kind"],
    name: "Vertex AI service account",
    description: "Google Cloud service account key.",
  },
  {
    id: 606,
    kind: "aws-access-key" as Identity["kind"],
    name: "Bedrock access key",
    description: "AWS access key for Amazon Bedrock.",
  },
];

/**
 * The Hub's answer to an identity write it refuses: 400 without a kind or a
 * name (it stores any kind), 409 for a name another identity has.
 */
const refuseIdentity = (body: { kind?: string; name?: string }, id?: number) =>
  body.kind == null || body.kind === ""
    ? {
        status: 400,
        error:
          "Key: 'Identity.Kind' Error:Field validation for 'Kind' failed on the 'required' tag",
      }
    : body.name == null || body.name === ""
      ? {
          status: 400,
          error:
            "Key: 'Identity.Name' Error:Field validation for 'Name' failed on the 'required' tag",
        }
      : mockIdentities.some((it) => it.name === body.name && it.id !== id)
        ? { status: 409, error: "UNIQUE constraint failed: Identity.Name" }
        : undefined;

export const mockIdentities: Identity[] = [
  ...Array.from({ length: 19 }, (_, index): Identity => ({
    id: 401 + index,
    kind: "source",
    name: `Source credential ${index + 1}`,
    description: "Credential reference used by the sample applications.",
  })),
  ...providerCredentials,
];

const taskDashboard: TaskDashboard[] = [];

const settings: SettingTypes = {
  "download.html.enabled": false,
  "git.insecure.enabled": false,
  "mvn.dependencies.update.forced": false,
  "mvn.insecure.enabled": false,
  "svn.insecure.enabled": false,
  "ui.target.order": [],
};

const handlers: HttpHandler[] = [
  http.get(hub`/generators`, () => HttpResponse.json(mockGenerators)),
  http.get(hub`/analysis/profiles`, () =>
    HttpResponse.json(mockAnalysisProfiles)
  ),
  http.get(hub`/tasks/report/queue`, () => HttpResponse.json(emptyTaskQueue)),
  http.get(hub`/tasks/report/dashboard`, () =>
    HttpResponse.json(taskDashboard)
  ),
  http.get(hub`/tasks`, () =>
    HttpResponse.json([], { headers: { "X-Total": "0" } })
  ),
  http.get(hub`/tickets`, () => HttpResponse.json([])),
  http.get(hub`/reviews`, () => HttpResponse.json([])),
  http.get(hub`/applications/:id/facts`, () => HttpResponse.json({})),
  http.get(hub`/tags/:id`, ({ params }) => {
    const tagId = Number(params.id);
    const tag = tagCategories
      .flatMap((category) => category.tags || [])
      .find((candidate) => candidate.id === tagId);
    return tag
      ? HttpResponse.json(tag)
      : HttpResponse.json({ message: "Tag not found" }, { status: 404 });
  }),
  http.get(hub`/tagcategories`, () => HttpResponse.json(tagCategories)),
  http.get(hub`/businessservices`, () =>
    HttpResponse.json(mockBusinessServices)
  ),
  http.get(hub`/identities`, () => HttpResponse.json(mockIdentities)),
  // Credential writes, as the Hub answers them: it stores any kind, so the
  // two proposed model provider kinds too.
  http.post(hub`/identities`, async ({ request }) => {
    const body = (await request.json()) as New<Identity>;
    const refusal = refuseIdentity(body);
    if (refusal != null) {
      return HttpResponse.json(
        { error: refusal.error },
        { status: refusal.status }
      );
    }
    const identity: Identity = {
      ...body,
      id: Math.max(0, ...mockIdentities.map((it) => it.id)) + 1,
    };
    mockIdentities.push(identity);
    return HttpResponse.json(identity, { status: 201 });
  }),
  http.put(hub`/identities/:id`, async ({ params, request }) => {
    const index = mockIdentities.findIndex((it) => it.id === Number(params.id));
    if (index < 0) return new HttpResponse(null, { status: 404 });
    const body = (await request.json()) as Identity;
    const refusal = refuseIdentity(body, mockIdentities[index].id);
    if (refusal != null) {
      return HttpResponse.json(
        { error: refusal.error },
        { status: refusal.status }
      );
    }
    mockIdentities[index] = { ...body, id: mockIdentities[index].id };
    return new HttpResponse(null, { status: 204 });
  }),
  http.delete(hub`/identities/:id`, ({ params }) => {
    const index = mockIdentities.findIndex((it) => it.id === Number(params.id));
    if (index < 0) return new HttpResponse(null, { status: 404 });
    mockIdentities.splice(index, 1);
    return new HttpResponse(null, { status: 204 });
  }),
  http.get(hub`/settings/:key`, ({ params }) => {
    const key = params.key as keyof SettingTypes;
    return key in settings
      ? HttpResponse.json(settings[key])
      : new HttpResponse(null, { status: 404 });
  }),
  // The Hub answers a setting PUT with 204 and no body.
  http.put(hub`/settings/:key`, async ({ params, request }) => {
    const key = params.key as keyof SettingTypes;
    if (!(key in settings)) return new HttpResponse(null, { status: 404 });
    const value = (await request.json()) as boolean | number[];
    const writableSettings = settings as Record<
      keyof SettingTypes,
      boolean | number[]
    >;
    writableSettings[key] = value;
    return new HttpResponse(null, { status: 204 });
  }),
];

export default handlers;
