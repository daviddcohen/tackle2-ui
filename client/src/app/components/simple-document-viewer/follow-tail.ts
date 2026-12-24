import { useCallback, useLayoutEffect, useRef } from "react";
import type { CodeEditorProps } from "@patternfly/react-code-editor";

/** The Monaco editor that the PatternFly `CodeEditor` hands to `onEditorDidMount`. */
export type CodeEditorInstance = Parameters<
  NonNullable<CodeEditorProps["onEditorDidMount"]>
>[0];

const AT_END = "end";

/** Where the reader is: at the end, or the scroll and cursor to restore. */
const readView = (editor: CodeEditorInstance) => {
  const lineCount = editor.getModel()?.getLineCount();
  if (lineCount == null) return null;
  const lastVisibleLine = editor.getVisibleRanges().at(-1)?.endLineNumber;
  // No visible line: the editor is not laid out yet.
  return lastVisibleLine == null || lastVisibleLine >= lineCount
    ? AT_END
    : editor.saveViewState();
};

/**
 * Keeps the reader's place in a read-only `CodeEditor` when a refresh replaces
 * its code, which Monaco answers by going back to line 1. A reader at the end
 * follows the new end, any other stays where they were. Another `documentKey`
 * starts at the top.
 *
 * Returns the handler for `onEditorDidMount`.
 */
export const useKeepEditorPlace = (
  documentKey: string,
  code: string | undefined
) => {
  const editorRef = useRef<CodeEditorInstance>();
  const shown = useRef({ documentKey, code });
  const view = useRef<ReturnType<typeof readView>>(null);
  // Runs before the editor gets the new code.
  useLayoutEffect(() => {
    const previous = shown.current;
    shown.current = { documentKey, code };
    view.current =
      editorRef.current != null &&
      previous.documentKey === documentKey &&
      previous.code &&
      code
        ? readView(editorRef.current)
        : null;
  }, [code, documentKey]);

  return useCallback((editor: CodeEditorInstance) => {
    editorRef.current = editor;
    editor.onDidChangeModelContent(() => {
      const before = view.current;
      view.current = null;
      if (before === AT_END) {
        editor.revealLine(editor.getModel()?.getLineCount() ?? 1);
      } else if (before != null) {
        editor.restoreViewState(before);
      }
    });
  }, []);
};
