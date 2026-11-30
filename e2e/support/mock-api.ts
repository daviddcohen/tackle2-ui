/**
 * Direct calls to the MSW-mocked Hub API from inside the page (the service
 * worker only answers requests made by the page). Use these to set up or
 * inspect server state; assert user-visible behavior through the UI.
 */
import type { Page } from "@playwright/test";

import { expect } from "./fixtures";
import { type World, gotoWorld } from "./mock-world";

export const AGENTIC_API = "/hub/prototype/agentic";

export interface ApiResponse<T = unknown> {
  status: number;
  body: T;
}

/** `fetch` from the page; `path` is relative to the Hub root (`/hub`). */
export const hubRequest = <T = unknown>(
  page: Page,
  method: string,
  path: string,
  body?: unknown
): Promise<ApiResponse<T>> =>
  page.evaluate(
    async ({ method, url, body }) => {
      const response = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const text = await response.text();
      let parsed: unknown = null;
      try {
        parsed = text ? JSON.parse(text) : null;
      } catch {
        parsed = text;
      }
      return { status: response.status, body: parsed as T };
    },
    { method, url: `/hub${path}`, body }
  );

/**
 * Same as `hubRequest`, relative to the prototype API root (the execution
 * plane, until it moves to the Hub).
 */
export const agenticRequest = <T = unknown>(
  page: Page,
  method: string,
  path: string,
  body?: unknown
) => hubRequest<T>(page, method, `/prototype/agentic${path}`, body);

/** GET that must succeed; returns the body. */
export const agenticGet = async <T>(page: Page, path: string) => {
  const response = await agenticRequest<T>(page, "GET", path);
  expect(response.status, `GET ${path}`).toBe(200);
  return response.body;
};

/** The Hub's agentic resources (`/hub/agentic`), and the proposed ones. */
export const HUB_AGENTIC_API = "/hub/agentic";

/** A Hub agentic resource, as the configuration plane serves it. */
export interface HubResource<Spec = Record<string, unknown>> {
  metadata: {
    name: string;
    labels?: Record<string, string>;
    annotations?: Record<string, string>;
  };
  spec: Spec;
}

/** Same as `hubRequest`, relative to `HUB_AGENTIC_API`. */
export const hubAgenticRequest = <T = unknown>(
  page: Page,
  method: string,
  path: string,
  body?: unknown
) => hubRequest<T>(page, method, `/agentic${path}`, body);

/** GET of a Hub agentic route that must succeed; returns the body. */
export const hubAgenticGet = async <T>(page: Page, path: string) => {
  const response = await hubAgenticRequest<T>(page, "GET", path);
  expect(response.status, `GET ${HUB_AGENTIC_API}${path}`).toBe(200);
  return response.body;
};

/**
 * Opens a light page in `world` and waits until the mock service worker
 * answers agentic requests with the world's status.
 */
export const bootMockApi = async (page: Page, world: World = {}) => {
  await gotoWorld(page, "/applications", world);
  await expect
    .poll(
      async () => (await hubAgenticRequest(page, "GET", "/skills")).status,
      { timeout: 20_000 }
    )
    .toBe(world.apiError ? 503 : 200);
};
