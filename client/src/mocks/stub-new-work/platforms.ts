import { type HttpHandler, HttpResponse, http } from "msw/http";

import type { SourcePlatform } from "@app/api/models";
import { hub } from "@app/api/rest";

/**
 * Stub handlers for the Hub's platforms:
 *   https://github.com/konveyor/tackle2-hub/blob/main/internal/api/platform.go
 *
 * No platforms are defined: a platform `kind` also needs its coordinates
 * schema (`/schemas/...`), which is not stubbed.
 */
const handlers: HttpHandler[] = [
  http.get(hub`/platforms`, () => HttpResponse.json(mockPlatforms)),

  http.get(hub`/platforms/:id`, () =>
    HttpResponse.json({ error: "Platform not found" }, { status: 404 })
  ),
];

export const mockPlatforms: SourcePlatform[] = [];

export default handlers;
