import { rest } from "msw";

import { withCapabilities } from "@app/test-config/capabilities";
import { renderHook, waitFor } from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import { useFetchAvailableModels, useFetchProviders } from "./providers";

/** Every request to the providers routes, answered with an empty list. */
const recordProviderRequests = () => {
  const paths: string[] = [];
  server.use(
    rest.get("*/hub/agentic/providers*", (req, res, ctx) => {
      paths.push(req.url.pathname);
      return res(ctx.json([]));
    })
  );
  return paths;
};

/** Lets a query that is enabled send its request. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

describe("provider queries", () => {
  it("useFetchProviders reads the providers while the capability is on", async () => {
    const paths = recordProviderRequests();
    const { result } = renderHook(() => useFetchProviders());
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(paths).toEqual(["/hub/agentic/providers"]);
  });

  it("useFetchProviders sends no request with providers off", async () => {
    withCapabilities({ providers: false });
    const paths = recordProviderRequests();
    const { result } = renderHook(() => useFetchProviders());
    await settle();
    expect(paths).toEqual([]);
    expect(result.current.providers).toEqual([]);
    expect(result.current.isLoading).toBe(false);
  });

  it("useFetchAvailableModels reads a provider's models while the capability is on", async () => {
    const paths = recordProviderRequests();
    const { result } = renderHook(() => useFetchAvailableModels("anthropic"));
    await waitFor(() => expect(result.current.isFetching).toBe(false));
    expect(paths).toEqual(["/hub/agentic/providers/anthropic/models"]);
  });

  it("useFetchAvailableModels sends no request with providers off", async () => {
    withCapabilities({ providers: false });
    const paths = recordProviderRequests();
    const { result } = renderHook(() => useFetchAvailableModels("anthropic"));
    await settle();
    expect(paths).toEqual([]);
    expect(result.current.availableModels).toEqual([]);
  });
});
