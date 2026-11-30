import axios from "axios";

import { agenticErrorReason } from "@app/agentic";
import { isNotFoundError } from "@app/queries/retry";
import { withCapabilities } from "@app/test-config/capabilities";

import { serveHub } from "./__fixtures__/hub-server";
import {
  getAgentRunLog,
  getAgentRunResource,
  getAgentRunTranscript,
  wholeUtf8Length,
} from "./agent-run-observability";

const HUB = "/hub/agentic";

const utf8 = (text: string) => new TextEncoder().encode(text);

/**
 * Answers log reads from `bytes`, four bytes from the requested offset on,
 * with `X-Log-Source`. Through axios itself: the test server turns a binary
 * body into text, and a cut character is what this exercises.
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

afterEach(() => jest.restoreAllMocks());

describe("Agent run observability on the Hub", () => {
  it("counts only whole UTF-8 characters", () => {
    expect(wholeUtf8Length(utf8("abc"))).toBe(3);
    expect(wholeUtf8Length(utf8("a€").subarray(0, 2))).toBe(1);
    expect(wholeUtf8Length(utf8("a€").subarray(0, 3))).toBe(1);
    expect(wholeUtf8Length(utf8("a€"))).toBe(4);
    expect(wholeUtf8Length(utf8("𝄞").subarray(0, 3))).toBe(0);
    expect(wholeUtf8Length(new Uint8Array())).toBe(0);
  });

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
        complete: false,
      });
      read += chunk.text;
      offset = chunk.nextOffset;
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

  it("is complete once the log is the saved one, and reads an unknown source as live", async () => {
    serveLog(utf8("done"), "saved");
    await expect(
      getAgentRunLog({ name: "r", container: "agent" })
    ).resolves.toMatchObject({ source: "saved", complete: true, text: "done" });
    serveLog(utf8("more"), "archived");
    await expect(
      getAgentRunLog({ name: "r", container: "agent" })
    ).resolves.toMatchObject({ source: "live", complete: false });
  });

  it("returns a saved log whole, a character cut at its end replaced", async () => {
    const cut = utf8("ok €").subarray(0, 4);
    jest.spyOn(axios, "get").mockResolvedValue({
      data: cut.slice().buffer,
      headers: { "x-log-source": "saved" },
    });
    await expect(
      getAgentRunLog({ name: "r", container: "agent", offset: 10 })
    ).resolves.toMatchObject({
      text: "ok \uFFFD",
      nextOffset: 14,
      complete: true,
    });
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
