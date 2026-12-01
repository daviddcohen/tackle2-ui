import { QueryClient } from "@tanstack/react-query";
import { rest } from "msw";

import { Application } from "@app/api/models";
import { act, renderHook, waitFor } from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import { AgenticQueryGroup, agenticKeys } from "./agentic/keys";
import {
  useBulkDeleteApplicationMutation,
  useBulkPatchApplicationsMutation,
  useCreateApplicationMutation,
  useFetchApplicationById,
  useUpdateApplicationMutation,
} from "./applications";

describe("application by id query", () => {
  it("reports a missing application after one request", async () => {
    let requests = 0;
    server.use(
      rest.get("*/applications/99999", (_req, res, ctx) => {
        requests += 1;
        return res(ctx.status(404));
      })
    );
    // The test providers turn retries off; restore React Query's defaults
    // (3 retries) without the backoff, so this guards the query's own policy.
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: 3, retryDelay: 0 } },
    });
    const { result } = renderHook(() => useFetchApplicationById(99999, false), {
      queryClient,
    });
    await waitFor(() => expect(result.current.fetchError).not.toBeNull());
    expect(requests).toBe(1);
  });
});

describe("application writes", () => {
  const application = { id: 1, name: "Customer Management" } as Application;

  /** A client with agentic lists read, to see which a write invalidates. */
  const seeded = () => {
    const queryClient = new QueryClient();
    const groups: AgenticQueryGroup[] = [
      "applicationMigrations",
      "planRuns",
      "agentRunObservability",
      "skills",
    ];
    groups.forEach((group) =>
      queryClient.setQueryData(agenticKeys.list(group), [])
    );
    return queryClient;
  };

  const invalidatedGroups = (queryClient: QueryClient) =>
    (
      [
        "applicationMigrations",
        "planRuns",
        "agentRunObservability",
        "skills",
      ] as AgenticQueryGroup[]
    ).filter(
      (group) =>
        queryClient.getQueryState(agenticKeys.list(group))?.isInvalidated
    );

  // The migration views compose the preflight (a repository) from the
  // application, and runs join its name: an edit refreshes them.
  const AFFECTED: AgenticQueryGroup[] = [
    "applicationMigrations",
    "planRuns",
    "agentRunObservability",
  ];

  beforeEach(() => {
    server.use(
      rest.put("*/applications/:id", (_req, res, ctx) => res(ctx.status(204))),
      rest.post("*/applications", (_req, res, ctx) =>
        res(ctx.status(201), ctx.json(application))
      ),
      rest.delete("*/applications", (_req, res, ctx) => res(ctx.status(204)))
    );
  });

  it("refreshes the migration views after an edit", async () => {
    const queryClient = seeded();
    const { result } = renderHook(
      () => useUpdateApplicationMutation(jest.fn(), jest.fn()),
      { queryClient }
    );
    await act(() => result.current.mutateAsync(application));
    expect(invalidatedGroups(queryClient)).toEqual(AFFECTED);
  });

  it("refreshes the migration views after a bulk edit", async () => {
    const queryClient = seeded();
    const { result } = renderHook(
      () => useBulkPatchApplicationsMutation(jest.fn(), jest.fn()),
      { queryClient }
    );
    await act(() =>
      result.current.mutateAsync({
        applications: [application],
        patch: (app) => app,
      })
    );
    expect(invalidatedGroups(queryClient)).toEqual(AFFECTED);
  });

  it("refreshes the migration views after a create and a delete", async () => {
    const queryClient = seeded();
    const { result } = renderHook(
      () => ({
        create: useCreateApplicationMutation(jest.fn(), jest.fn()),
        remove: useBulkDeleteApplicationMutation(jest.fn(), jest.fn()),
      }),
      { queryClient }
    );
    await act(() =>
      result.current.create.mutateAsync({ name: "New" } as Omit<
        Application,
        "id"
      >)
    );
    expect(invalidatedGroups(queryClient)).toEqual(AFFECTED);

    AFFECTED.forEach((group) =>
      queryClient.setQueryData(agenticKeys.list(group), [])
    );
    expect(invalidatedGroups(queryClient)).toEqual([]);
    await act(() => result.current.remove.mutateAsync({ ids: [1] }));
    expect(invalidatedGroups(queryClient)).toEqual(AFFECTED);
  });
});
