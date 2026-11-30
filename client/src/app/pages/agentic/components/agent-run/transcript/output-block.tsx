import * as React from "react";
import { useTranslation } from "react-i18next";
import {
  ClipboardCopyButton,
  CodeBlock,
  CodeBlockAction,
  CodeBlockCode,
  ExpandableSection,
  ExpandableSectionToggle,
} from "@patternfly/react-core";
import textStyles from "@patternfly/react-styles/css/utilities/Text/text";

import { DiffLine, splitLines } from "./diff-lines";
import { TRANSCRIPT_CLASS } from "./transcript-items";

const KEY = "agentic.agentRun.transcript";

/** Lines of output shown before "Show all": about a screenful. */
export const OUTPUT_PREVIEW_LINES = 20;
/** Output only this much longer than the preview shows whole. */
const OUTPUT_SLACK_LINES = 5;

/** A diff's added and removed lines, in PatternFly's status text colours. */
const DIFF_LINE_CLASS: Record<DiffLine["kind"], string | undefined> = {
  added: textStyles.textColorStatusSuccess,
  removed: textStyles.textColorStatusDanger,
  context: undefined,
  skipped: textStyles.textColorSubtle,
};

/** Diff lines in their colours (added, removed); plain text otherwise. */
const renderLines = (lines: string[], diff?: DiffLine[], offset = 0) =>
  diff == null
    ? lines.join("\n")
    : lines.map((line, index) => (
        <React.Fragment key={index}>
          {index > 0 && "\n"}
          <span className={DIFF_LINE_CLASS[diff[offset + index].kind]}>
            {line}
          </span>
        </React.Fragment>
      ));

export interface OutputBlockProps {
  id: string;
  /** The output, or the text of the diff's lines. */
  text: string;
  /** A diff's lines, to colour what was added and removed. */
  diff?: DiffLine[];
  /** Names the block, which takes focus to scroll its long lines. */
  label: string;
  copyLabel: string;
}

/**
 * Tool output or a diff: monospace on the code block's grey. More than one
 * line has a copy button for the whole text. Long text shows its first
 * lines and a "Show all" control; the rest renders only when asked for, so
 * a huge output costs nothing until then.
 */
export const OutputBlock: React.FC<OutputBlockProps> = ({
  id,
  text,
  diff,
  label,
  copyLabel,
}) => {
  const { t } = useTranslation();
  const [isCopied, setIsCopied] = React.useState(false);
  const [copyFailed, setCopyFailed] = React.useState(false);
  const [isShowingAll, setIsShowingAll] = React.useState(false);
  const lines = React.useMemo(() => splitLines(text), [text]);
  const isLong = lines.length > OUTPUT_PREVIEW_LINES + OUTPUT_SLACK_LINES;
  const restId = `${id}-rest`;
  const toggleId = `${id}-toggle`;
  const copy = () => {
    // Denied (permission, an insecure origin) or no clipboard at all: the
    // tooltip says so instead of an unhandled rejection.
    const done = navigator.clipboard?.writeText(text);
    if (done == null) {
      setCopyFailed(true);
      return;
    }
    done.then(
      () => setIsCopied(true),
      () => setCopyFailed(true)
    );
  };
  return (
    <CodeBlock
      actions={
        lines.length > 1 && (
          <CodeBlockAction>
            <ClipboardCopyButton
              id={`${id}-copy`}
              aria-label={copyLabel}
              variant="plain"
              onClick={copy}
              exitDelay={isCopied || copyFailed ? 1500 : 600}
              onTooltipHidden={() => {
                setIsCopied(false);
                setCopyFailed(false);
              }}
            >
              {isCopied
                ? t(`${KEY}.copied`)
                : copyFailed
                  ? t(`${KEY}.copyFailed`)
                  : t(`${KEY}.copy`)}
            </ClipboardCopyButton>
          </CodeBlockAction>
        )
      }
    >
      {/* A long line scrolls (by keyboard too), like a terminal: a
          focusable, named region. */}
      <CodeBlockCode
        className={`${TRANSCRIPT_CLASS}__output`}
        role="region"
        tabIndex={0}
        aria-label={label}
      >
        {renderLines(
          isLong ? lines.slice(0, OUTPUT_PREVIEW_LINES) : lines,
          diff
        )}
        {isLong && (
          <ExpandableSection
            isExpanded={isShowingAll}
            isDetached
            contentId={restId}
            toggleId={toggleId}
          >
            {isShowingAll &&
              renderLines(
                lines.slice(OUTPUT_PREVIEW_LINES),
                diff,
                OUTPUT_PREVIEW_LINES
              )}
          </ExpandableSection>
        )}
      </CodeBlockCode>
      {isLong && (
        <ExpandableSectionToggle
          isExpanded={isShowingAll}
          onToggle={setIsShowingAll}
          contentId={restId}
          toggleId={toggleId}
          direction="up"
        >
          {isShowingAll
            ? t(`${KEY}.showFewerLines`)
            : t(`${KEY}.showAllLines`, { count: lines.length })}
        </ExpandableSectionToggle>
      )}
    </CodeBlock>
  );
};
