import { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { getTaskByIdAndFormat, getTextFileById } from "@app/api/rest";
import type { FakeEditor } from "@app/test-config/fake-monaco-editor";

import { ISimpleDocumentViewerProps, SimpleDocumentViewer } from ".";

jest.mock("@monaco-editor/react", () =>
  jest.requireActual("@app/test-config/fake-monaco-editor")
);

jest.mock("@app/api/rest", () => ({
  ...jest.requireActual("@app/api/rest"),
  getTaskByIdAndFormat: jest.fn(),
  getTextFileById: jest.fn(),
}));

const fetchTaskDocument = jest.mocked(getTaskByIdAndFormat);
const fetchFile = jest.mocked(getTextFileById);

const { mountedEditors, resetFakeEditors } = jest.requireMock(
  "@monaco-editor/react"
) as { mountedEditors: FakeEditor[]; resetFakeEditors: () => void };
const lastEditor = () => mountedEditors[mountedEditors.length - 1];

const ATTACHMENT = { id: 7, name: "report.yaml" };

const renderViewer = (props: Partial<ISimpleDocumentViewerProps> = {}) => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  const defaults: ISimpleDocumentViewerProps = {
    taskId: 42,
    documentId: "LOG_VIEW",
    attachments: [],
  };
  const view = render(<SimpleDocumentViewer {...defaults} {...props} />, {
    wrapper,
  });
  return {
    ...view,
    rerender: (next: Partial<ISimpleDocumentViewerProps>) =>
      view.rerender(
        <SimpleDocumentViewer {...defaults} {...props} {...next} />
      ),
  };
};

describe("SimpleDocumentViewer", () => {
  beforeEach(() => {
    resetFakeEditors();
    fetchFile.mockResolvedValue("kind: report");
  });

  it("keeps the editor and the language when the attachments change", async () => {
    fetchTaskDocument.mockResolvedValue("state: Running");
    const user = userEvent.setup();
    const { rerender } = renderViewer();
    await screen.findByText("state: Running");

    await user.click(screen.getByRole("button", { name: "YAML" }));
    await waitFor(() =>
      expect(fetchTaskDocument).toHaveBeenLastCalledWith(42, "yaml", false)
    );
    await screen.findByText("state: Running");
    const editor = lastEditor();

    rerender({ attachments: [ATTACHMENT] });

    expect(lastEditor()).toBe(editor);
    expect(screen.getByRole("button", { name: "YAML" })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
  });

  it("shows the attachment named by documentId once it is known", async () => {
    fetchTaskDocument.mockResolvedValue("state: Running");
    const { rerender } = renderViewer({ documentId: "LOG_VIEW" });
    await screen.findByText("state: Running");

    rerender({ documentId: ATTACHMENT.id, attachments: [ATTACHMENT] });

    expect(await screen.findByText("kind: report")).toBeInTheDocument();
    expect(fetchFile).toHaveBeenCalledWith(ATTACHMENT.id);
  });

  it("fetches the document once more when polling stops", async () => {
    fetchTaskDocument.mockResolvedValue("state: Running");
    const { rerender } = renderViewer({ refetchInterval: 60_000 });
    await screen.findByText("state: Running");
    expect(fetchTaskDocument).toHaveBeenCalledTimes(1);

    rerender({ refetchInterval: false });

    await waitFor(() => expect(fetchTaskDocument).toHaveBeenCalledTimes(2));
  });

  /** Refreshes a log of two lines, which has three by then. */
  const refreshWith = async (lastVisibleLine: number) => {
    fetchTaskDocument
      .mockResolvedValueOnce("line 1\nline 2")
      .mockResolvedValue("line 1\nline 2\nline 3");
    renderViewer();
    await waitFor(() => expect(lastEditor()?.value).toBe("line 1\nline 2"));
    const editor = lastEditor();
    editor.lastVisibleLine = lastVisibleLine;

    await userEvent.click(
      screen.getByRole("button", { name: "terms.refresh" })
    );
    await waitFor(() => expect(editor.value).toContain("line 3"));
    return editor;
  };

  it("follows the end of a growing log for a reader at its end", async () => {
    const editor = await refreshWith(2);
    expect(editor.revealLine).toHaveBeenCalledWith(3);
  });

  it("keeps the place of a reader who scrolled up", async () => {
    const editor = await refreshWith(1);
    expect(editor.restoreViewState).toHaveBeenCalledWith({
      lastVisibleLine: 1,
    });
    expect(editor.revealLine).not.toHaveBeenCalled();
  });
});
