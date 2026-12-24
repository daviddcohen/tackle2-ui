import { QueryClient } from "@tanstack/react-query";
import type { JsonBodyType } from "msw";
import { HttpResponse, http } from "msw/http";
import { delay } from "msw/utils/delay";

import { Application } from "@app/api/models";
import { act, renderHook, waitFor } from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import { AgenticQueryGroup, agenticKeys } from "./agentic/keys";
import {
  useBulkDeleteApplicationMutation,
  useBulkPatchApplicationsMutation,
  useCreateApplicationMutation,
  useFetchApplicationById,
  useFetchApplications,
  useUpdateApplicationMutation,
} from "./applications";
import { useFetchArchetypeById, useFetchArchetypes } from "./archetypes";
import { isNotFoundError } from "./retry";
import { useDeleteReviewMutation } from "./reviews";

describe("application by id query", () => {
  it("reports a missing application after one request", async () => {
    let requests = 0;
    server.use(
      http.get("*/applications/99999", () => {
        requests += 1;
        return new HttpResponse(null, { status: 404 });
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

describe("a first load that fails", () => {
  const POLL_MS = 20;

  beforeEach(() => {
    jest.spyOn(console, "log").mockImplementation(() => {});
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });

  /** What a page tells of the query: its state on each render. */
  type Shown = "loading" | "error" | "data";
  const show = (isLoading: boolean, error: unknown, hasData: boolean): Shown =>
    hasData ? "data" : isLoading && error == null ? "loading" : "error";

  const cases: [string, string, JsonBodyType, () => Shown][] = [
    [
      "applications",
      "*/applications",
      [{ id: 1, name: "Customer Management" }],
      () => {
        const query = useFetchApplications(POLL_MS);
        // The inventory table reads isLoading alone.
        expect(query.isLoading && query.error != null).toBe(false);
        return show(query.isLoading, query.error, query.data.length > 0);
      },
    ],
    [
      "an application",
      "*/applications/1",
      { id: 1, name: "Customer Management" },
      () => {
        const query = useFetchApplicationById(1, POLL_MS);
        return show(
          query.isLoading,
          query.fetchError,
          query.application != null
        );
      },
    ],
    [
      "archetypes",
      "*/archetypes",
      [{ id: 1, name: "Java EE Application" }],
      () => {
        const query = useFetchArchetypes(POLL_MS);
        return show(query.isFetching, query.error, query.archetypes.length > 0);
      },
    ],
    [
      "an archetype",
      "*/archetypes/1",
      { id: 1, name: "Java EE Application" },
      () => {
        const query = useFetchArchetypeById(1, POLL_MS);
        return show(
          query.isFetching,
          query.fetchError,
          query.archetype != null
        );
      },
    ],
  ];

  it.each(cases)(
    "recovers %s by itself, and shows the error until then",
    async (_name, path, reply, useShown) => {
      let requests = 0;
      server.use(
        http.get(path, async () => {
          requests += 1;
          // Long enough for a poll's loading state to be rendered.
          await delay(10);
          return requests > 3
            ? HttpResponse.json(reply)
            : new HttpResponse(null, { status: 503 });
        })
      );
      const shown: Shown[] = [];
      renderHook(() => {
        const now = useShown();
        if (shown.at(-1) !== now) shown.push(now);
      });
      await waitFor(() => expect(shown.at(-1)).toBe("data"));
      // Not back to the loading state for each poll in between.
      expect(shown).toEqual(["loading", "error", "data"]);
      expect(console.log).toHaveBeenCalledTimes(3);
    }
  );

  it.each([
    [
      "application",
      "*/applications/1",
      () => useFetchApplicationById(1, POLL_MS).fetchError,
    ],
    [
      "archetype",
      "*/archetypes/1",
      () => useFetchArchetypeById(1, POLL_MS).fetchError,
    ],
  ] as const)(
    "asks for a missing %s once, not on every poll",
    async (_name, path, useError) => {
      let requests = 0;
      server.use(
        http.get(path, () => {
          requests += 1;
          return new HttpResponse(null, { status: 404 });
        })
      );
      const { result } = renderHook(() => useError());
      await waitFor(() => expect(isNotFoundError(result.current)).toBe(true));
      await act(() => delay(POLL_MS * 5));
      expect(requests).toBe(1);
      expect(isNotFoundError(result.current)).toBe(true);
    }
  );

  it("does not show one application's error for another", async () => {
    let answer = () => {};
    const held = new Promise<void>((resolve) => (answer = resolve));
    server.use(
      http.get(
        "*/applications/1",
        () => new HttpResponse(null, { status: 503 })
      ),
      http.get("*/applications/2", async () => {
        await held;
        return HttpResponse.json({ id: 2, name: "Inventory" });
      })
    );
    const { result, rerender } = renderHook(
      ({ id }: { id: number }) => useFetchApplicationById(id, false),
      { initialProps: { id: 1 } }
    );
    await waitFor(() => expect(result.current.fetchError).not.toBeNull());
    rerender({ id: 2 });
    expect(result.current.fetchError).toBeNull();
    expect(result.current.isLoading).toBe(true);
    answer();
    await waitFor(() => expect(result.current.application?.id).toBe(2));
  });
});

describe("a refresh that fails after the first load", () => {
  const POLL_MS = 20;

  const cases = [
    [
      "application",
      "*/applications/1",
      () => {
        const { application, fetchError } = useFetchApplicationById(1, POLL_MS);
        return { entity: application, fetchError };
      },
    ],
    [
      "archetype",
      "*/archetypes/1",
      () => {
        const { archetype, fetchError } = useFetchArchetypeById(1, POLL_MS);
        return { entity: archetype, fetchError };
      },
    ],
  ] as const;

  beforeEach(() => {
    jest.spyOn(console, "log").mockImplementation(() => {});
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it.each(cases)(
    "stops asking for an %s that was deleted",
    async (_name, path, useEntity) => {
      let requests = 0;
      server.use(
        http.get(path, () => {
          requests += 1;
          return requests === 1
            ? HttpResponse.json({ id: 1, name: "Customer Management" })
            : new HttpResponse(null, { status: 404 });
        })
      );
      const { result } = renderHook(() => useEntity());
      await waitFor(() => expect(result.current.entity).toBeDefined());
      await waitFor(() =>
        expect(isNotFoundError(result.current.fetchError)).toBe(true)
      );
      await act(() => delay(POLL_MS * 5));
      expect(requests).toBe(2);
      expect(isNotFoundError(result.current.fetchError)).toBe(true);
    }
  );

  it.each(cases)(
    "keeps the %s through an outage and catches up by itself",
    async (_name, path, useEntity) => {
      let name: string | undefined = "Before";
      server.use(
        http.get(path, () =>
          name != null
            ? HttpResponse.json({ id: 1, name })
            : new HttpResponse(null, { status: 503 })
        )
      );
      const { result } = renderHook(() => useEntity());
      await waitFor(() => expect(result.current.entity?.name).toBe("Before"));
      name = undefined;
      await waitFor(() => expect(result.current.fetchError).not.toBeNull());
      expect(result.current.entity?.name).toBe("Before");
      name = "After";
      await waitFor(() => expect(result.current.fetchError).toBeNull());
      expect(result.current.entity?.name).toBe("After");
    }
  );
});

describe("application writes", () => {
  const application = { id: 1, name: "Customer Management" } as Application;

  // What these lists show depends on the applications: their names, their
  // repositories, and which ones a plan matches.
  const AFFECTED: AgenticQueryGroup[] = [
    "applicationMigrations",
    "planRuns",
    "agentRunObservability",
    "plans",
  ];

  /** A client with agentic lists read, to see which a write invalidates. */
  const seeded = () => {
    const queryClient = new QueryClient();
    AFFECTED.forEach((group) =>
      queryClient.setQueryData(agenticKeys.list(group), [])
    );
    return queryClient;
  };

  const invalidatedGroups = (queryClient: QueryClient) =>
    AFFECTED.filter(
      (group) =>
        queryClient.getQueryState(agenticKeys.list(group))?.isInvalidated
    );

  beforeEach(() => {
    server.use(
      http.put(
        "*/applications/:id",
        () => new HttpResponse(null, { status: 204 })
      ),
      http.post("*/applications", () =>
        HttpResponse.json(application, { status: 201 })
      ),
      http.delete(
        "*/applications",
        () => new HttpResponse(null, { status: 204 })
      )
    );
  });

  it("shows on the application's page what was saved, without waiting for a poll", async () => {
    let saved = { ...application, review: { id: 3, name: "" } } as Application;
    server.use(
      http.get("*/applications/1", () => HttpResponse.json(saved)),
      http.put("*/applications/1", async ({ request }) => {
        saved = (await request.json()) as Application;
        return new HttpResponse(null, { status: 204 });
      }),
      http.delete("*/reviews/3", () => {
        saved = { ...saved, review: undefined };
        return new HttpResponse(null, { status: 204 });
      })
    );
    const { result } = renderHook(() => ({
      shown: useFetchApplicationById(1, false).application,
      edit: useUpdateApplicationMutation(jest.fn(), jest.fn()),
      bulkEdit: useBulkPatchApplicationsMutation(jest.fn(), jest.fn()),
      discardReview: useDeleteReviewMutation(),
    }));
    await waitFor(() => expect(result.current.shown).toEqual(saved));

    act(() => result.current.edit.mutate({ ...saved, name: "Renamed" }));
    await waitFor(() => expect(result.current.shown?.name).toBe("Renamed"));

    const identities = [{ id: 5, name: "Git", role: "source" as const }];
    act(() =>
      result.current.bulkEdit.mutate({
        applications: [saved],
        patch: (app) => ({ ...app, identities }),
      })
    );
    await waitFor(() =>
      expect(result.current.shown?.identities).toEqual(identities)
    );

    act(() => result.current.discardReview.mutate({ id: 3, name: "Renamed" }));
    await waitFor(() => expect(result.current.shown?.review).toBeUndefined());
  });

  it("refreshes the migration views and the plans after an edit", async () => {
    const queryClient = seeded();
    const { result } = renderHook(
      () => useUpdateApplicationMutation(jest.fn(), jest.fn()),
      { queryClient }
    );
    await act(() => result.current.mutateAsync(application));
    expect(invalidatedGroups(queryClient)).toEqual(AFFECTED);
  });

  it("refreshes the migration views and the plans after a bulk edit", async () => {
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

  it("refreshes the migration views and the plans after a create and a delete", async () => {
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
