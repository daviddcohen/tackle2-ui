import { HttpResponse, http } from "msw/http";

import {
  controllerObject,
  serveHub,
} from "@app/api/rest/agentic/__fixtures__/hub-server";
import { updateAgent } from "@app/api/rest/agentic/agents";
import { userManager } from "@app/auth/oidc/userManager";
import { server } from "@mocks/server";

import "./axios-auth";

/*
 * What the caller of a save gets when the session has expired: the
 * interceptors as the app registers them, over the Hub's 401.
 */

const mockSession = { token: "" };

jest.mock("@app/Constants", () => ({
  ...jest.requireActual("@app/Constants"),
  isAuthRequired: true,
}));

jest.mock("@app/auth/oidc/userManager", () => ({
  userManager: {
    getUser: () => Promise.resolve({ access_token: mockSession.token }),
    signinSilent: jest.fn(),
    signinRedirect: jest.fn(),
  },
}));

const signinSilent = jest.mocked(userManager.signinSilent);
const signinRedirect = jest.mocked(userManager.signinRedirect);

const agent = controllerObject("Agent", "migration-agent");
const PATH = "/hub/agentic/agents/migration-agent";
const EXPIRED = "Token (jti=4) not-valid: Token expired.";

const save = () =>
  updateAgent({
    id: "migration-agent",
    name: "migration-agent",
    description: "",
    model: { id: "gcp-vertex-ai" },
    skills: { add: [], remove: [] },
    skillCollections: { add: [], remove: [] },
    prompt: "Migrate with care.",
    capabilities: [],
    parameters: [],
  });

describe("A save with an expired session", () => {
  let puts: { token: string | null; body: unknown }[];

  beforeEach(() => {
    puts = [];
    mockSession.token = "expired";
    signinSilent.mockReset();
    signinRedirect.mockReset();
    signinRedirect.mockResolvedValue();
    serveHub({ [`GET ${PATH}`]: agent });
    server.use(
      http.put(PATH, async ({ request }) => {
        const token = request.headers.get("Authorization");
        const body: unknown = await request.json().catch(() => undefined);
        puts.push({ token, body });
        return token === "Bearer renewed"
          ? new HttpResponse(null, { status: 204 })
          : HttpResponse.json({ error: EXPIRED }, { status: 401 });
      })
    );
  });

  /** The silent refresh gives the session `token`. */
  const refreshTo = (token: string) =>
    signinSilent.mockImplementation(() => {
      mockSession.token = token;
      return Promise.resolve({ access_token: token } as Awaited<
        ReturnType<typeof userManager.signinSilent>
      >);
    });

  it("goes through, sent again as it was, once the session is renewed", async () => {
    refreshTo("renewed");
    await expect(save()).resolves.toMatchObject({
      prompt: "Migrate with care.",
    });
    expect(puts.map(({ token }) => token)).toEqual([
      "Bearer expired",
      "Bearer renewed",
    ]);
    expect(puts[1].body).toMatchObject({
      spec: { prompt: "Migrate with care." },
    });
    expect(puts[1].body).toEqual(puts[0].body);
    expect(signinRedirect).not.toHaveBeenCalled();
  });

  it("fails as Unauthorized with the Hub's reason, and asks for a login, when it cannot be renewed", async () => {
    signinSilent.mockRejectedValue(new Error("login_required"));
    await expect(save()).rejects.toMatchObject({
      response: { status: 401, data: { error: EXPIRED } },
    });
    expect(puts).toHaveLength(1);
    expect(signinRedirect).toHaveBeenCalledTimes(1);
  });

  it("is sent again only once when the Hub refuses the renewed session too", async () => {
    refreshTo("refused");
    await expect(save()).rejects.toMatchObject({
      response: { status: 401 },
    });
    expect(puts).toHaveLength(2);
    expect(signinRedirect).toHaveBeenCalledTimes(1);
  });
});
