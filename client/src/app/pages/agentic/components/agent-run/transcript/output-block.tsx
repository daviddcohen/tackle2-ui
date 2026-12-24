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

import { TranscriptDiff } from "@app/agentic";

import { DiffLine, diffLineText, diffLines, splitLines } from "./diff-lines";
import { TRANSCRIPT_CLASS } from "./transcript-items";

const KEY = "agentic.agentRun.transcript";

/** About one screen. */
const OUTPUT_PREVIEW_LINES = 20;
/** Text that is only this much longer shows in full. */
const OUTPUT_SLACK_LINES = 5;

const DIFF_LINE_CLASS: Record<DiffLine["kind"], string | undefined> = {
  added: textStyles.textColorStatusSuccess,
  removed: textStyles.textColorStatusDanger,
  context: undefined,
  skipped: textStyles.textColorSubtle,
};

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
  text: string;
  /** Set for a diff, to color its lines. */
  diff?: DiffLine[];
  /** The name of the block for screen readers. */
  label: string;
  copyLabel: string;
  /** Wraps long lines, which scroll otherwise. */
  isWrapped?: boolean;
  /** Long text shows in full from the start. */
  startsExpanded?: boolean;
}

/**
 * Tool output or a diff. Long text shows its first lines, and "Show all"
 * renders the rest, because an output can be huge.
 */
export const OutputBlock: React.FC<OutputBlockProps> = ({
  id,
  text,
  diff,
  label,
  copyLabel,
  isWrapped = false,
  startsExpanded = false,
}) => {
  const { t } = useTranslation();
  const [isCopied, setIsCopied] = React.useState(false);
  const [copyFailed, setCopyFailed] = React.useState(false);
  const [isShowingAll, setIsShowingAll] = React.useState(startsExpanded);
  const lines = React.useMemo(() => splitLines(text), [text]);
  const isLong = lines.length > OUTPUT_PREVIEW_LINES + OUTPUT_SLACK_LINES;
  const restId = `${id}-rest`;
  const toggleId = `${id}-toggle`;
  const copy = () => {
    // The browser can refuse the clipboard, or have none on an insecure page.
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
      <CodeBlockCode
        className={isWrapped ? undefined : `${TRANSCRIPT_CLASS}__output`}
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

/** A file change. Shows nothing when no line differs. */
export const DiffBlock: React.FC<
  TranscriptDiff & Pick<OutputBlockProps, "id" | "isWrapped" | "startsExpanded">
> = ({ path, oldText, newText, ...blockProps }) => {
  const { t } = useTranslation();
  const lines = React.useMemo(
    () => diffLines({ path, oldText, newText }),
    [path, oldText, newText]
  );
  if (lines.length === 0) return null;
  return (
    <OutputBlock
      {...blockProps}
      text={lines.map(diffLineText).join("\n")}
      diff={lines}
      label={t(`${KEY}.diffLabel`, { path })}
      copyLabel={t(`${KEY}.copyDiff`, { path })}
    />
  );
};
