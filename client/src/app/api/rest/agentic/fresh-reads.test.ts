import axios, { AxiosHeaders, InternalAxiosRequestConfig } from "axios";
import { rest } from "msw";

import { server } from "@mocks/server";

import { freshAgenticRead } from "./fresh-reads";
import {
  HUB_AGENTIC_PATHS as H,
  PROPOSED_AGENTIC_PATHS as P,
  pathOf,
} from "./paths";

const request = (method: string, url: string) =>
  freshAgenticRead({
    method,
    url,
    headers: new AxiosHeaders(),
  } as InternalAxiosRequestConfig);

describe("freshAgenticRead", () => {
  it.each([
    `${H.skills}/house-rules`,
    `${H.agents}?filter=managed:true`,
    P.defaultGateway,
    pathOf(P.providerModels, { name: "anthropic" }),
  ])("asks for an answer from the Hub on a read of %s", (url) => {
    const { headers } = request("get", url);
    expect(headers.get("Cache-Control")).toBe("no-cache");
    expect(headers.get("Pragma")).toBe("no-cache");
  });

  it.each([
    ["post", H.skills],
    ["put", `${H.skills}/house-rules`],
    ["put", P.defaultGateway],
    ["get", "/hub/applications"],
    ["get", "/hub/settings/other.setting"],
    ["get", "/hub/agenticfoo"],
  ])("leaves %s %s as it is", (method, url) => {
    expect(request(method, url).headers.has("Cache-Control")).toBe(false);
  });

  it("applies to the reads the app sends, on the Hub routes and the proposed ones", async () => {
    const sent: Record<string, string | null> = {};
    server.use(
      rest.get(H.gateways, (req, res, ctx) => {
        sent.gateways = req.headers.get("cache-control");
        return res(ctx.json([]));
      }),
      rest.get(P.defaultGateway, (req, res, ctx) => {
        sent.defaultGateway = req.headers.get("cache-control");
        return res(ctx.json(""));
      })
    );
    await axios.get(H.gateways);
    await axios.get(P.defaultGateway);
    expect(sent).toEqual({ gateways: "no-cache", defaultGateway: "no-cache" });
  });
});
