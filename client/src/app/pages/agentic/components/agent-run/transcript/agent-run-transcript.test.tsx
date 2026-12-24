import { ComponentProps } from "react";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import {
  AgentRunTranscript as Transcript,
  StageAgentRun,
  TranscriptEntry,
} from "@app/agentic";
import { useFetchAgentRunTranscript } from "@app/queries/agentic";
import { clipboardText } from "@app/test-config/clipboard-text";

import { AgentRunTranscript } from "./agent-run-transcript";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);
jest.mock("@app/queries/agentic", () => ({
  ...jest.requireActual("@app/queries/agentic"),
  useFetchAgentRunTranscript: jest.fn(),
}));

const agentRun: StageAgentRun = {
  name: "run-1-migrate",
  runId: "1",
  stageId: "2",
  phase: "Running",
  containers: ["skill-loader", "agent"],
};

const refetch = jest.fn();
const respond = (
  transcript: Transcript | undefined,
  overrides: Partial<ReturnType<typeof useFetchAgentRunTranscript>> = {}
) =>
  jest.mocked(useFetchAgentRunTranscript).mockReturnValue({
    transcript,
    isUnavailable: false,
    isLoading: false,
    fetchError: null,
    refetch,
    ...overrides,
  });

/** The transcript of a running stage, unless `props` say otherwise. */
const view = (
  props: Partial<ComponentProps<typeof AgentRunTranscript>> = {}
) => (
  <AgentRunTranscript
    agentRun={agentRun}
    agentName="Java Code Migrator"
    phase="Running"
    {...props}
  />
);

const at = (time: string) => `2026-11-16T${time}Z`;

const plan: TranscriptEntry = {
  kind: "plan",
  id: "0",
  at: at("21:24:03"),
  entries: [
    { content: "Prepare workspace", status: "completed" },
    { content: "Migrate code", status: "inProgress" },
    { content: "Push branch", status: "pending" },
  ],
};
const agentMessage: TranscriptEntry = {
  kind: "message",
  id: "1",
  at: at("21:24:05"),
  role: "agent",
  text: "I'll start from the **proposal**.",
};
const thought: TranscriptEntry = {
  kind: "thought",
  id: "2",
  at: at("21:24:06"),
  text: "## Check the _EJB_ usage first.\nThen the REST resources.",
};
const failedBuild: TranscriptEntry = {
  kind: "toolCall",
  id: "3",
  at: at("21:24:09"),
  toolCallId: "toolu_build",
  title: "Run mvn compile",
  toolKind: "execute",
  status: "failed",
  output: "[\u001b[1;31mERROR\u001b[m] BUILD FAILURE\n[ERROR] 1 error",
};
const edit: TranscriptEntry = {
  kind: "toolCall",
  id: "4",
  at: at("21:24:20"),
  toolCallId: "toolu_edit",
  title: "text_editor · src/Main.java",
  toolKind: "edit",
  status: "completed",
  output: "The file has been edited.",
  diffs: [
    {
      path: "src/Main.java",
      oldText: "package a;\n@Stateless\nclass Main {}\n",
      newText: "package a;\n@ApplicationScoped\nclass Main {}\n",
    },
  ],
};
const userMessage: TranscriptEntry = {
  kind: "message",
  id: "7",
  at: at("21:35:44"),
  role: "user",
  text: "Skip the tests.",
};
const entries: TranscriptEntry[] = [
  plan,
  agentMessage,
  thought,
  failedBuild,
  edit,
  { kind: "status", id: "5", at: at("21:31:02"), text: "Context compacted." },
  { kind: "gap", id: "6", from: at("21:31:10"), to: at("21:35:10") },
  userMessage,
];

const transcriptRegion = () =>
  screen.getByRole("region", { name: "Transcript" });
const messages = () =>
  within(transcriptRegion()).getAllByRole("region", { name: /^Message from / });
const toggleFor = (title: RegExp) =>
  screen.getByRole("button", { name: title });
/** Markdown shows once the chatbot's renderer has loaded. */
const markdownLoaded = () => screen.findAllByTestId("markdown");

beforeEach(() => jest.clearAllMocks());

describe("the entries", () => {
  it("are messages of the agent and the user, divided by notices and gaps", async () => {
    respond({ status: "recording", entries });
    render(view());
    await markdownLoaded();

    const [steps, agent, user, ...others] = messages();
    expect(others).toEqual([]);
    expect(
      within(steps)
        .getAllByRole("listitem")
        .map((step) => step.textContent)
    ).toEqual([
      "Prepare workspace Completed",
      "Migrate code In progress",
      "Push branch Pending",
    ]);

    expect(within(agent).getByText("Java Code Migrator")).toBeVisible();
    expect(within(agent).getByText("AI")).toBeVisible();
    expect(
      within(agent).getByText("I'll start from the **proposal**.")
    ).toBeVisible();
    expect(within(agent).getByText("Run mvn compile")).toBeVisible();

    expect(user).toHaveAccessibleName(/^Message from User at /);
    expect(within(user).queryByText("AI")).toBeNull();
    expect(within(user).getByText("Skip the tests.")).toBeVisible();

    for (const divider of ["Context compacted.", "Interrupted for 4m"]) {
      expect(screen.getByText(divider).closest("section")).toBeNull();
    }
  });

  it("carry their UTC time, to match the log", async () => {
    respond({ status: "complete", entries: [agentMessage] });
    render(view());
    await markdownLoaded();
    expect(messages()[0]).toHaveAccessibleName(
      "Message from Java Code Migrator at 2026-11-16 21:24:05 (UTC 21:24:05)"
    );
  });

  it("show a thought's first line, and the whole thought once opened", async () => {
    respond({ status: "complete", entries: [thought] });
    render(view());
    expect(screen.queryByText(/Then the REST resources\./)).toBeNull();
    await userEvent.click(toggleFor(/^Thought: Check the EJB usage first\.$/));
    expect(await screen.findByText(/Then the REST resources\./)).toBeVisible();
  });

  it("load no image, and give a link no opener: an address could carry out what the agent read", async () => {
    const text = (name: string) =>
      `First.\n![${name}](https://example.com/a.png) [${name}](https://example.com/b)`;
    respond({
      status: "complete",
      entries: [
        { ...agentMessage, text: text("message") },
        { ...thought, text: text("thought") },
        {
          kind: "question",
          id: "3",
          at: at("21:24:07"),
          askId: "kask-1",
          text: text("question"),
        },
      ],
    });
    render(view());
    await userEvent.click(toggleFor(/^Thought: First\.$/));
    await waitFor(() =>
      expect(
        screen
          .getAllByRole("link", { name: /^(message|thought|question)$/ })
          .map((link) => link.getAttribute("rel"))
      ).toEqual(Array(3).fill("noopener noreferrer"))
    );
    expect(within(transcriptRegion()).queryAllByRole("img")).toEqual([]);
  });

  it("stay opened or closed as the reader left them when more arrive", async () => {
    respond({ status: "recording", entries: [edit, failedBuild] });
    const { rerender } = render(view());
    await userEvent.click(toggleFor(/text_editor/));
    await userEvent.click(toggleFor(/Run mvn compile/));

    respond({
      status: "recording",
      entries: [
        agentMessage,
        { ...edit, id: "10" },
        { ...failedBuild, id: "11" },
      ],
    });
    rerender(view());
    expect(toggleFor(/text_editor/)).toHaveAttribute("aria-expanded", "true");
    expect(toggleFor(/Run mvn compile/)).toHaveAttribute(
      "aria-expanded",
      "false"
    );
  });

  it("are counted for screen readers as they arrive, a second time too", () => {
    jest.useFakeTimers();
    try {
      respond({ status: "recording", entries: [agentMessage] });
      const { rerender } = render(view());
      const announcement = () =>
        transcriptRegion().querySelector(
          ".pf-chatbot__messagebox-announcement"
        );
      expect(announcement()).toHaveTextContent("");
      for (const shown of [
        [agentMessage, thought],
        [agentMessage, thought, edit],
      ]) {
        respond({ status: "recording", entries: shown });
        rerender(view());
        expect(announcement()).toHaveTextContent("1 new transcript entry");
        act(() => jest.advanceTimersByTime(1000));
        expect(announcement()).toHaveTextContent("");
      }
    } finally {
      jest.useRealTimers();
    }
  });
});

describe("a tool call", () => {
  it("opens and closes from the keyboard, with its output and diff", async () => {
    respond({ status: "complete", entries: [edit] });
    render(view());
    const toggle = toggleFor(/text_editor · src\/Main\.java/);
    // The kind shows, as the title does not say it.
    expect(toggle).toHaveTextContent(
      "Edittext_editor · src/Main.javaCompleted"
    );
    toggle.focus();
    await userEvent.keyboard("{Enter}");
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(
      screen.getByRole("region", { name: "Diff of src/Main.java" }).textContent
    ).toBe(" package a;\n-@Stateless\n+@ApplicationScoped\n class Main {}");
    expect(screen.getByText("The file has been edited.")).toBeVisible();

    await userEvent.keyboard(" ");
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("The file has been edited.")).toBeNull();
  });

  it("is open when it failed, and copies its output without color codes", async () => {
    const user = userEvent.setup();
    respond({ status: "complete", entries: [failedBuild] });
    render(view());
    expect(toggleFor(/Run mvn compile/)).toHaveTextContent("Failed");
    const output = "[ERROR] BUILD FAILURE\n[ERROR] 1 error";
    expect(
      screen.getByRole("region", { name: "Output of Run mvn compile" })
        .textContent
    ).toBe(output);
    await user.click(screen.getByRole("button", { name: "Copy output" }));
    expect(await clipboardText()).toBe(output);
  });

  it("says so when the output could not be copied", async () => {
    respond({ status: "complete", entries: [failedBuild] });
    render(view());
    const user = userEvent.setup();
    const writeText = jest
      .spyOn(navigator.clipboard, "writeText")
      .mockRejectedValue(new Error("denied"));
    const copy = screen.getByRole("button", { name: "Copy output" });
    await user.click(copy);
    await user.unhover(copy);
    await user.hover(copy);
    expect(await screen.findByRole("tooltip")).toHaveTextContent("Copy failed");
    writeText.mockRestore();
  });

  it("shows the start of a long output, all of it on request, and copies all of it", async () => {
    const user = userEvent.setup();
    const output = Array.from({ length: 60 }, (_, i) => `line ${i + 1}`);
    respond({
      status: "complete",
      entries: [{ ...failedBuild, output: output.join("\n") }],
    });
    render(view());
    const region = screen.getByRole("region", { name: /^Output of / });
    expect(region).toHaveTextContent("line 1");
    expect(region).not.toHaveTextContent("line 60");
    await user.click(screen.getByRole("button", { name: "Copy output" }));
    expect(await clipboardText()).toBe(output.join("\n"));
    await user.click(screen.getByRole("button", { name: "Show all 60 lines" }));
    expect(region).toHaveTextContent("line 60");
  });

  it("reads Not finished, not In progress, once the stage no longer runs", () => {
    respond({
      status: "complete",
      entries: [plan, { ...failedBuild, status: "inProgress" }],
    });
    const { rerender } = render(view());
    // The plan's step and the tool call.
    expect(screen.getAllByText("In progress")).toHaveLength(2);
    rerender(view({ phase: "AwaitingApproval" }));
    expect(screen.getAllByText("Not finished")).toHaveLength(2);
    expect(screen.getByText("Not started")).toBeVisible();
    expect(screen.queryByText("In progress")).toBeNull();
    expect(screen.queryByText("Pending")).toBeNull();
  });

  it("is numbered for screen readers when its title repeats", () => {
    respond({
      status: "complete",
      entries: [
        failedBuild,
        { ...failedBuild, id: "9", toolCallId: "toolu_again" },
      ],
    });
    render(view());
    expect(
      screen
        .getAllByRole("region", { name: /^Output of / })
        .map((region) => region.getAttribute("aria-label"))
    ).toEqual(["Output of Run mvn compile", "Output of Run mvn compile (2)"]);
  });
});

describe("a transcript with nothing to show, or not all of it", () => {
  it.each([
    ["recording", "Running", "No transcript entries yet."],
    // The recording of a live stage may not have started.
    ["none", "Running", "No transcript entries yet."],
    ["complete", "Succeeded", "This transcript has no entries."],
    ["none", "Succeeded", "No transcript for this run"],
  ] as const)("says for %s, %s: %s", (status, phase, text) => {
    respond({ status, entries: [] });
    render(view({ phase }));
    expect(screen.getByText(text)).toBeVisible();
  });

  it("offers the logs of a stage that was not recorded", async () => {
    const onViewLogs = jest.fn();
    respond({ status: "skipped", skipReason: "approveMode", entries: [] });
    render(view({ onViewLogs }));
    expect(
      screen.getByRole("heading", { name: "No transcript for this run" })
    ).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "View logs" }));
    expect(onViewLogs).toHaveBeenCalled();
  });

  it("shows the stage's own messages when it was not recorded", async () => {
    respond({ status: "skipped", skipReason: "approveMode", entries: [] });
    render(
      view({
        messages: [
          {
            role: "agent",
            content: "Found 4 risks.",
            timestamp: at("21:20:00"),
          },
        ],
      })
    );
    expect(await screen.findByText("Found 4 risks.")).toBeVisible();
    expect(screen.queryByText("No transcript for this run")).toBeNull();
  });

  it("says when parts were not recorded", () => {
    respond({ status: "incomplete", entries });
    render(view());
    expect(
      screen.getByText("Parts of this transcript were not recorded.")
    ).toBeVisible();
  });

  it("says when it could not be read, with Try again and what it had shown", async () => {
    respond(undefined, { isLoading: true });
    const { rerender } = render(view());
    expect(screen.getByText("Loading transcript")).toBeInTheDocument();

    respond(undefined, { fetchError: new Error("x") });
    rerender(view());
    expect(
      screen.getByRole("heading", {
        level: 2,
        name: /The transcript could not be loaded/,
      })
    ).toBeVisible();

    respond({ status: "recording", entries }, { fetchError: new Error("x") });
    rerender(view());
    expect(
      screen.getByText("The transcript could not be loaded")
    ).toBeVisible();
    expect(transcriptRegion()).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });
});

describe("on a Hub that keeps no transcripts", () => {
  beforeEach(() => respond(undefined, { isUnavailable: true }));

  it("shows what the live session showed, and says that it is not kept", async () => {
    const liveEntries = [userMessage, agentMessage];
    const { rerender } = render(view({ liveEntries, isLiveAttached: true }));
    await markdownLoaded();
    expect(messages()).toHaveLength(2);
    expect(screen.getByText("The agent is working")).toBeInTheDocument();

    // The page does not see what the agent does while it is not attached.
    rerender(view({ liveEntries, isLiveAttached: false }));
    expect(messages()).toHaveLength(2);
    expect(screen.queryByText("The agent is working")).toBeNull();

    rerender(view({ liveEntries, phase: "Succeeded" }));
    expect(messages()).toHaveLength(2);
    expect(
      screen.getByText(
        "The run ended. This transcript is not kept after you leave the page."
      )
    ).toBeVisible();
  });

  it("shows nothing without a live session", () => {
    const { container } = render(view());
    expect(container).toBeEmptyDOMElement();
  });
});
