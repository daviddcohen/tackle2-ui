import { QueryClient } from "@tanstack/react-query";

import { serveHub } from "@app/api/rest/agentic/__fixtures__/hub-server";
import { withCapabilities } from "@app/test-config/capabilities";
import { act, renderHook, waitFor } from "@app/test-config/test-utils";

import { ApplicationsQueryKey } from "../applications";
import { IdentitiesQueryKey } from "../identities";

import { useFetchApplicationMigrations } from "./application-migrations";
import { POLL_RUN_MS } from "./policy";

// The composed view (`applicationMigrations` off) reads the Hub
// applications and identities: from the app's own queries while they are
// fresh, so it does not read `/hub/applications` beside the inventory.

const applications = [
  { id: 1, name: "Inventory", repository: { url: "https://git/inv" } },
  { id: 2, name: "Billing" },
];

const routes = {
  "GET /hub/agentic/workflowruns": [],
  "GET /hub/agentic/workflows": [],
  "GET /hub/applications": applications,
  "GET /hub/identities": [],
};

const RUNS_PATH = "/hub/agentic/workflowruns";
const runs = (phase: string) => [
  {
    metadata: {
      name: "to-quarkus-b4m9q",
      labels: { "konveyor.io/application": "1" },
    },
    spec: { workflowRef: "to-quarkus" },
    status: { phase },
  },
];

const readsOf = (requests: { method: string; path: string }[], path: string) =>
  requests.filter((request) => request.path === path).length;

const render = (queryClient: QueryClient) =>
  renderHook(() => useFetchApplicationMigrations([1, 2]), { queryClient });

describe("useFetchApplicationMigrations, composed", () => {
  beforeEach(() => withCapabilities({ applicationMigrations: false }));
  afterEach(() => jest.useRealTimers());

  it("takes the applications and identities the app has just read", async () => {
    const requests = serveHub(routes);
    const queryClient = new QueryClient();
    queryClient.setQueryData([ApplicationsQueryKey], applications);
    queryClient.setQueryData([IdentitiesQueryKey], []);

    const { result } = render(queryClient);
    await waitFor(() =>
      expect(Object.keys(result.current.migrations)).toEqual(["1", "2"])
    );
    // Composed from the cached applications: Billing has no repository.
    expect(result.current.migrations[2].preflight).toBe("blocked");
    expect(readsOf(requests, "/hub/applications")).toBe(0);
    expect(readsOf(requests, "/hub/identities")).toBe(0);
  });

  it("reads them once and keeps them when the app has not", async () => {
    const requests = serveHub(routes);
    const queryClient = new QueryClient();

    const { result } = render(queryClient);
    await waitFor(() =>
      expect(Object.keys(result.current.migrations)).toEqual(["1", "2"])
    );
    expect(result.current.migrations[2].preflight).toBe("blocked");
    expect(readsOf(requests, "/hub/applications")).toBe(1);
    expect(queryClient.getQueryData([ApplicationsQueryKey])).toEqual(
      applications
    );

    // Another view read while they are fresh shares them.
    renderHook(() => useFetchApplicationMigrations([1]), { queryClient });
    await waitFor(() =>
      expect(readsOf(requests, "/hub/agentic/workflowruns")).toBe(2)
    );
    expect(readsOf(requests, "/hub/applications")).toBe(1);
  });

  it("reads them again once the app's copy is invalidated", async () => {
    const requests = serveHub(routes);
    const queryClient = new QueryClient();
    queryClient.setQueryData([ApplicationsQueryKey], applications);
    await queryClient.invalidateQueries({ queryKey: [ApplicationsQueryKey] });

    const { result } = render(queryClient);
    await waitFor(() =>
      expect(Object.keys(result.current.migrations)).toEqual(["1", "2"])
    );
    expect(readsOf(requests, "/hub/applications")).toBe(1);
  });

  it("does not render again when a poll brings the same answer", async () => {
    jest.useFakeTimers();
    const requests = serveHub({
      ...routes,
      [`GET ${RUNS_PATH}`]: runs("Running"),
    });
    let renders = 0;
    const { result } = renderHook(
      () => {
        renders++;
        return useFetchApplicationMigrations([1, 2]);
      },
      { queryClient: new QueryClient() }
    );
    await waitFor(() => expect(result.current.hasMigrations).toBe(true));

    const rendersBefore = renders;
    const readsBefore = readsOf(requests, RUNS_PATH);
    await act(() => jest.advanceTimersByTimeAsync(3 * POLL_RUN_MS));
    expect(readsOf(requests, RUNS_PATH)).toBeGreaterThan(readsBefore);
    expect(renders).toBe(rendersBefore);
  });

  it("reads a running migration again until it has ended, then no more", async () => {
    jest.useFakeTimers();
    const answers = { ...routes, [`GET ${RUNS_PATH}`]: runs("Running") };
    const requests = serveHub(answers);
    const { result } = render(new QueryClient());
    const phase = () => result.current.migrations[1]?.runPhase;
    await waitFor(() => expect(phase()).toBe("Running"));

    answers[`GET ${RUNS_PATH}`] = runs("Succeeded");
    await act(() => jest.advanceTimersByTimeAsync(POLL_RUN_MS));
    await waitFor(() => expect(phase()).toBe("Succeeded"));

    const reads = readsOf(requests, RUNS_PATH);
    await act(() => jest.advanceTimersByTimeAsync(3 * POLL_RUN_MS));
    expect(readsOf(requests, RUNS_PATH)).toBe(reads);
  });
});
