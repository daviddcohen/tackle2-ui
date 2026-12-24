import axios, { AxiosError, AxiosHeaders } from "axios";

import { agenticErrorReason } from "@app/agentic";
import type { ProposedWorkflowRunStageStatus } from "@app/api/agentic/proposed";
import { isNotFoundError } from "@app/queries/retry";
import { withCapabilities } from "@app/test-config/capabilities";
import { getAxiosErrorMessage } from "@app/utils/utils";

import { hubReply, serveHub } from "./__fixtures__/hub-server";
import {
  getAgentRunLog,
  getAgentRunResource,
  getAgentRunTranscript,
  getPlanRunAgentRuns,
} from "./agent-run-observability";
import { resetSharedLists } from "./lists";

const HUB = "/hub/agentic";

const utf8 = (text: string) => new TextEncoder().encode(text);

/**
 * Answers each log read with the next four bytes of `bytes`, which can cut a
 * character in half. It mocks axios, because the test server turns a binary
 * body into text.
 */
const serveLog = (bytes: Uint8Array, source?: string) =>
  jest.spyOn(axios, "get").mockImplementation(async (_url, config) => {
    const params = config?.params as { offset?: number } | undefined;
    const offset = params?.offset ?? 0;
    return {
      data: bytes.slice(offset, offset + 4).buffer,
      headers: source != null ? { "x-log-source": source } : {},
    };
  });

afterEach(() => {
  jest.restoreAllMocks();
  resetSharedLists();
});

const stage = (
  name: string,
  phase: ProposedWorkflowRunStageStatus["phase"],
  agentRunName: string
): ProposedWorkflowRunStageStatus => ({
  name,
  phase,
  agentRef: "migration-agent",
  agentRunName,
});

const migrating = {
  ...stage("migrate", "Running", "r-1-migrate"),
  execution: { mode: "approve" },
  awaitingDecision: { since: "2026-11-02T09:10:00Z" },
};

/** Plan run r-1 on application 1: analyzed, its second stage at its gate. */
const workflowRun = {
  metadata: { name: "r-1", labels: { "konveyor.io/application": "1" } },
  spec: { workflowRef: "to-quarkus" },
  status: {
    phase: "Running",
    stages: [stage("analyze", "Succeeded", "r-1-analyze"), migrating],
  },
};

const agentRun = (name: string, status: object) => ({
  metadata: { name, labels: { "konveyor.io/application": "1" } },
  spec: { agentRef: "migration-agent" },
  status,
});

const ended = {
  phase: "Succeeded",
  startTime: "2026-11-02T09:01:00Z",
  completionTime: "2026-11-02T09:05:00Z",
} as const;
const running = {
  phase: "Running",
  startTime: "2026-11-02T09:06:00Z",
} as const;

/** The Hub's answers about plan run r-1. */
const routes = {
  [`GET ${HUB}/workflowruns/r-1`]: workflowRun,
  "GET /hub/applications": [{ id: 1, name: "Coolstore" }],
  [`GET ${HUB}/gateways`]: [],
  [`GET ${HUB}/agentruns/r-1-analyze`]: agentRun("r-1-analyze", ended),
  [`GET ${HUB}/agentruns/r-1-migrate`]: agentRun("r-1-migrate", running),
};

describe("A plan run's stage agent runs on the Hub", () => {
  it("are read with their application, and show that a stage waits for approval", async () => {
    serveHub(routes);
    expect(await getPlanRunAgentRuns("r-1")).toMatchObject([
      {
        name: "r-1-analyze",
        runId: "r-1",
        application: { id: 1, name: "Coolstore" },
        phase: "Succeeded",
      },
      { name: "r-1-migrate", runId: "r-1", phase: "AwaitingApproval" },
    ]);
  });

  it("names the model of the stage Agent's only Gateway, for an Agent created outside the Hub too", async () => {
    const requests = serveHub({
      ...routes,
      [`GET ${HUB}/gateways`]: [
        {
          metadata: { name: "claude" },
          spec: { provider: "anthropic", model: { name: "claude-model" } },
        },
      ],
      [`GET ${HUB}/agents`]: [
        {
          metadata: { name: "migration-agent" },
          spec: { image: "i", gateways: [{ ref: "claude" }] },
        },
      ],
    });
    const agentRuns = await getPlanRunAgentRuns("r-1");
    expect(agentRuns.map(({ usage }) => usage?.model)).toEqual([
      "claude-model",
      "claude-model",
    ]);
    // Unfiltered: the Hub's managed filter leaves such an Agent out.
    expect(
      requests.filter(({ path }) => path.startsWith(`${HUB}/agents`))
    ).toMatchObject([{ path: `${HUB}/agents`, query: "" }]);
  });

  it("leaves out a stage AgentRun the Hub no longer has, and fails on any other error", async () => {
    // Unrouted: the Hub's 404.
    const { [`GET ${HUB}/agentruns/r-1-analyze`]: _gone, ...withoutOne } =
      routes;
    serveHub(withoutOne);
    expect((await getPlanRunAgentRuns("r-1")).map(({ name }) => name)).toEqual([
      "r-1-migrate",
    ]);

    serveHub({
      ...routes,
      [`GET ${HUB}/agentruns/r-1-migrate`]: hubReply(500, { error: "no" }),
    });
    await expect(getPlanRunAgentRuns("r-1")).rejects.toMatchObject({
      response: { status: 500 },
    });
  });
});

describe("Agent run observability on the Hub", () => {
  it("reads a log in byte chunks without splitting a character", async () => {
    const text = "ok €uro 𝄞!";
    const get = serveLog(utf8(text), "live");
    let offset = 0;
    let read = "";
    for (let i = 0; i < 10 && offset < utf8(text).length; i++) {
      const chunk = await getAgentRunLog({
        name: "r-1-migrate",
        container: "agent",
        offset,
      });
      expect(chunk).toMatchObject({
        container: "agent",
        source: "live",
        offset,
      });
      read += chunk.text;
      offset = chunk.nextOffset ?? 0;
    }
    expect(read).toBe(text);
    expect(get.mock.calls[0]).toEqual([
      `${HUB}/agentruns/r-1-migrate/logs`,
      expect.objectContaining({
        params: { container: "agent", offset: 0 },
        responseType: "arraybuffer",
      }),
    ]);
  });

  it("reads a log by line in place of a byte offset", async () => {
    const get = serveLog(utf8("two\n"), "saved");
    await expect(
      getAgentRunLog({ name: "r", container: "agent", line: 1 })
    ).resolves.toEqual({
      container: "agent",
      source: "saved",
      text: "two\n",
    });
    expect(get.mock.calls[0][1]).toMatchObject({
      params: { container: "agent", line: 1 },
    });
  });

  it("fails with the Hub's own message, sent as bytes", async () => {
    jest.spyOn(axios, "get").mockRejectedValue(
      new AxiosError("Request failed", "ERR_BAD_RESPONSE", undefined, null, {
        status: 500,
        statusText: "",
        data: utf8('{"error":"boom"}').slice().buffer,
        headers: {},
        config: { headers: new AxiosHeaders() },
      })
    );
    const failure = await getAgentRunLog({
      name: "r",
      container: "agent",
    }).catch((error) => error);
    expect(getAxiosErrorMessage(failure)).toBe("boom");
  });

  it("sends no log or transcript read while the server serves neither", async () => {
    withCapabilities({ agentRunLogs: false, agentRunTranscript: false });
    const requests = serveHub({});
    const get = jest.spyOn(axios, "get");
    const log = await getAgentRunLog({
      name: "r-1-migrate",
      container: "agent",
    }).catch((error) => error);
    const transcript = await getAgentRunTranscript("r-1-migrate").catch(
      (error) => error
    );
    expect(agenticErrorReason(log)).toBe("Unavailable");
    expect(agenticErrorReason(transcript)).toBe("Unavailable");
    // Not a 404, which the readers take as "nothing written yet".
    expect(isNotFoundError(log)).toBe(false);
    expect(isNotFoundError(transcript)).toBe(false);
    expect(get).not.toHaveBeenCalled();
    expect(requests).toEqual([]);
  });

  it("reads the transcript and the AgentRun at their routes", async () => {
    const requests = serveHub({
      [`GET ${HUB}/agentruns/r-1-migrate`]: {
        metadata: { name: "r-1-migrate" },
        spec: { agentRef: "migration-agent" },
      },
    });
    await expect(getAgentRunResource("r-1-migrate")).resolves.toMatchObject({
      metadata: { name: "r-1-migrate" },
    });
    await getAgentRunTranscript("r-1-migrate").catch(() => undefined);
    expect(requests.map(({ path }) => path)).toEqual([
      `${HUB}/agentruns/r-1-migrate`,
      `${HUB}/agentruns/r-1-migrate/transcript`,
    ]);
  });
});
