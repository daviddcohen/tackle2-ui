import { QueryClient } from "@tanstack/react-query";
import { HttpResponse, http } from "msw/http";

import { hub } from "@app/api/rest";
import { stubAgentic, stubAgenticError } from "@app/test-config/agentic-stubs";
import { act, renderHook, waitFor } from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import { useRunCandidates } from "./use-run-candidates";

describe("useRunCandidates", () => {
  it("keeps what was read when a later read fails", async () => {
    server.use(
      http.get(hub`/applications`, () =>
        HttpResponse.json([{ id: 1, name: "Inventory" }])
      ),
      http.get(hub`/identities`, () => HttpResponse.json([]))
    );
    stubAgentic(server, {
      plans: [{ id: "plan", name: "Plan", description: "", stages: [] }],
      agents: [],
      planRuns: [],
      applicationMigrations: {},
    });
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const { result } = renderHook(() => useRunCandidates(undefined), {
      queryClient,
    });
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    stubAgenticError(server, "plans", 403);
    stubAgenticError(server, "planRuns", 403);
    await act(() => queryClient.refetchQueries());
    expect(result.current.plans.map(({ id }) => id)).toEqual(["plan"]);
    expect(result.current.isError).toBe(false);
  });
});
