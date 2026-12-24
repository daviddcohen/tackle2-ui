import userEvent from "@testing-library/user-event";
import { saveAs } from "file-saver";

import { StageAgentRun } from "@app/agentic";
import { AgentRunContainerLog, useAgentRunLogs } from "@app/queries/agentic";
import { stubAgentic } from "@app/test-config/agentic-stubs";
import {
  fakeLogViewer,
  resetFakeLogViewer,
} from "@app/test-config/fake-log-viewer";
import { installFakeResizeObserver } from "@app/test-config/fake-resize-observer";
import {
  act,
  render,
  screen,
  waitFor,
  within,
} from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import { AgentRunLogs } from "./agent-run-logs";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);
jest.mock("@patternfly/react-log-viewer", () =>
  jest.requireActual("@app/test-config/fake-log-viewer")
);
jest.mock("@app/queries/agentic", () => ({
  ...jest.requireActual("@app/queries/agentic"),
  useAgentRunLogs: jest.fn(),
}));
jest.mock("file-saver", () => ({ saveAs: jest.fn() }));

type ContainerLog = Omit<AgentRunContainerLog, "container">;

/** A live log with these lines, unless `overrides` say otherwise. */
const log = (
  lines: string[],
  overrides: Partial<ContainerLog> = {}
): ContainerLog => ({
  lines,
  source: "live",
  complete: false,
  isLoading: false,
  error: null,
  isNotFound: false,
  isNotRecorded: false,
  refetch: jest.fn(),
  ...overrides,
});
const SAVED = { source: "saved", complete: true } as const;

const serve = (logs: Record<string, ContainerLog>) =>
  jest
    .mocked(useAgentRunLogs)
    .mockImplementation((_name, containers) =>
      containers.map((container) => ({ container, ...logs[container] }))
    );

const logsView = (overrides: Partial<StageAgentRun> = {}) => {
  const agentRun: StageAgentRun = {
    name: "run-1-migrate",
    runId: "1",
    stageId: "2",
    phase: "Running",
    containers: ["skill-loader", "agent"],
    logSource: "live",
    ...overrides,
  };
  return <AgentRunLogs agentRun={agentRun} phase={agentRun.phase} />;
};

const shownLines = () =>
  within(screen.getByRole("list", { name: "log lines" }))
    .queryAllByRole("listitem")
    .map((item) => item.textContent);

const pickContainer = async (name: RegExp) => {
  await userEvent.click(screen.getByRole("button", { name: /^Container:/ }));
  await userEvent.click(screen.getByRole("option", { name }));
};

/** The log viewer reports that the reader scrolled up. */
const scrollUp = () =>
  act(() =>
    fakeLogViewer.props?.onScroll?.({
      scrollDirection: "backward",
      scrollOffset: 0,
      scrollOffsetToBottom: 400,
      scrollUpdateWasRequested: false,
    })
  );

/** The log viewer reports that it built its list again, at the top. */
const rebuildList = () =>
  act(() =>
    fakeLogViewer.props?.onScroll?.({
      scrollDirection: "forward",
      scrollOffset: 0,
      scrollOffsetToBottom: -1,
      scrollUpdateWasRequested: false,
    })
  );

const AGENT_LINES = ["agent one", "agent two", "agent three"];
const LOADER_LINES = ["sources: 2"];

beforeEach(() => {
  resetFakeLogViewer();
  jest.mocked(saveAs).mockReset();
  serve({ agent: log(AGENT_LINES), "skill-loader": log(LOADER_LINES) });
});

describe("AgentRunLogs", () => {
  it("shows the agent's log, another container's, or all of them", async () => {
    render(logsView());
    expect(screen.getByRole("region", { name: "Agent log" })).toBeVisible();
    expect(shownLines()).toEqual(AGENT_LINES);

    await pickContainer(/^Skill loader/);
    expect(
      screen.getByRole("region", { name: "Skill loader log" })
    ).toBeVisible();
    expect(shownLines()).toEqual(LOADER_LINES);

    await pickContainer(/^All containers/);
    expect(shownLines()).toEqual([
      "[skill-loader] sources: 2",
      "[agent] agent one",
      "[agent] agent two",
      "[agent] agent three",
    ]);
  });

  it("shows all logs together while a line is half written", async () => {
    jest
      .mocked(useAgentRunLogs)
      .mockImplementation(
        jest.requireActual("@app/queries/agentic").useAgentRunLogs
      );
    stubAgentic(server, {
      agentRunLogs: () => ({
        agent: { text: "agent one\nagent tw" },
        "skill-loader": { text: "sources: 2\n" },
      }),
    });
    render(logsView());
    expect(await screen.findByText("agent tw")).toBeVisible();
    // The agent's log is not read while another one shows.
    await pickContainer(/^Skill loader/);
    expect(await screen.findByText("sources: 2")).toBeVisible();
    await pickContainer(/^All containers/);
    await waitFor(() =>
      expect(shownLines()).toEqual([
        "[skill-loader] sources: 2",
        "[agent] agent one",
        "[agent] agent tw",
      ])
    );
  });

  it("opens on the skill loader when the agent wrote nothing", () => {
    serve({ agent: log([], SAVED), "skill-loader": log(LOADER_LINES, SAVED) });
    render(logsView({ phase: "Failed", logSource: "saved" }));
    expect(shownLines()).toEqual(LOADER_LINES);
  });

  it("follows new lines, until the reader scrolls up or pauses", async () => {
    const { rerender } = render(logsView());
    expect(fakeLogViewer.props?.scrollToRow).toBe(2);

    scrollUp();
    serve({
      agent: log([...AGENT_LINES, "agent four"]),
      "skill-loader": log(LOADER_LINES),
    });
    rerender(logsView());
    expect(shownLines()).toHaveLength(4);
    expect(fakeLogViewer.props?.scrollToRow).toBeUndefined();

    await userEvent.click(
      screen.getByRole("button", { name: "Resume following" })
    );
    expect(fakeLogViewer.props?.scrollToRow).toBe(3);
    await userEvent.click(
      screen.getByRole("button", { name: "Pause following" })
    );
    expect(fakeLogViewer.props?.scrollToRow).toBeUndefined();
  });

  it("shows a saved log at its end, with nothing to follow", () => {
    serve({ agent: log(AGENT_LINES, SAVED) });
    render(logsView({ phase: "Succeeded", logSource: "saved" }));
    expect(fakeLogViewer.props?.scrollToRow).toBe(2);
    expect(screen.queryByRole("button", { name: /following/ })).toBeNull();
  });

  it("stays at the last line when the page around it changes its height", async () => {
    const resizeObserver = installFakeResizeObserver();
    try {
      render(logsView());
      const body = screen.getByRole("list", { name: "log lines" })
        .parentElement as HTMLElement;
      Object.defineProperty(body, "clientHeight", { value: 467 });
      act(() => resizeObserver.resize(body));
      expect(fakeLogViewer.listHeight).toBe(467);
      await waitFor(() =>
        expect(fakeLogViewer.scrollToItem).toHaveBeenLastCalledWith(2, "end")
      );
    } finally {
      resizeObserver.restore();
    }
  });

  it("stops following in a search, and keeps the match in view when lines wrap", async () => {
    render(logsView());
    await userEvent.type(
      screen.getByRole("textbox", { name: "Search logs" }),
      "agent t"
    );
    expect(fakeLogViewer.props?.scrollToRow).toBeUndefined();
    // The matches are "agent two" and "agent three".
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    await userEvent.click(screen.getByRole("checkbox", { name: "Wrap lines" }));
    expect(fakeLogViewer.props?.isTextWrapped).toBe(true);
    rebuildList();
    await waitFor(() =>
      expect(fakeLogViewer.scrollToItem).toHaveBeenLastCalledWith(2, "center")
    );
  });

  it("downloads the log as the container wrote it", async () => {
    serve({
      agent: log(["23:35:45Z\tINFO\tstarted", "done"]),
      "skill-loader": log(LOADER_LINES),
    });
    render(logsView());
    expect(shownLines()).toEqual(["23:35:45Z       INFO    started", "done"]);

    const download = screen.getByRole("button", { name: "Download" });
    await userEvent.click(download);
    const [blob, name] = jest.mocked(saveAs).mock.lastCall ?? [];
    expect(name).toBe("run-1-migrate-agent.log");
    expect(await (blob as Blob).text()).toBe(
      "23:35:45Z\tINFO\tstarted\ndone\n"
    );

    await pickContainer(/^All containers/);
    await userEvent.click(screen.getByRole("button", { name: "Download" }));
    expect(jest.mocked(saveAs).mock.lastCall?.[1]).toBe(
      "run-1-migrate-all-containers.log"
    );
  });

  it.each<[string, ContainerLog, StageAgentRun["phase"]]>([
    ["No log lines yet", log([]), "Running"],
    // The pod has not started: the Hub names no source.
    ["No log lines yet", log([], { source: undefined }), "Pending"],
    ["This container wrote no log", log([], SAVED), "Succeeded"],
    ["No saved log", log([], { ...SAVED, isNotRecorded: true }), "Succeeded"],
    [
      "This stage has no log for this container",
      log([], { isNotFound: true, error: new Error("404") }),
      "Running",
    ],
  ])("says why there are no lines: %s", (text, empty, phase) => {
    serve({ agent: empty, "skill-loader": empty });
    render(logsView({ phase, logSource: undefined }));
    expect(screen.getByText(text)).toBeVisible();
    expect(screen.getByRole("button", { name: "Download" })).toBeDisabled();
  });

  it("says when the log could not be read, with Try again and the lines it had", async () => {
    serve({ agent: log([], { isLoading: true }) });
    const { rerender } = render(logsView());
    expect(
      screen.getByRole("progressbar", { name: "Loading log" })
    ).toBeVisible();

    const error = new Error("timeout");
    const errorTitle = { level: 2, name: /Log could not be loaded/ };
    serve({ agent: log([], { error }) });
    rerender(logsView());
    expect(screen.getByRole("heading", errorTitle)).toBeVisible();
    expect(screen.queryByText("No log lines yet")).toBeNull();

    const failed = log(AGENT_LINES, { error });
    serve({ agent: failed });
    rerender(logsView());
    expect(screen.getByRole("heading", errorTitle)).toBeVisible();
    expect(shownLines()).toEqual(AGENT_LINES);
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(failed.refetch).toHaveBeenCalled();
  });
});
