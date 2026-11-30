import * as React from "react";
import { useTranslation } from "react-i18next";
import { ToolResponse } from "@patternfly/chatbot";
import {
  Content,
  Flex,
  FlexItem,
  Icon,
  Label,
  Stack,
  StackItem,
  Tooltip,
} from "@patternfly/react-core";
import accessibilityStyles from "@patternfly/react-styles/css/utilities/Accessibility/accessibility";
import displayStyles from "@patternfly/react-styles/css/utilities/Display/display";
import sizingStyles from "@patternfly/react-styles/css/utilities/Sizing/sizing";
import textStyles from "@patternfly/react-styles/css/utilities/Text/text";

import { stripAnsi } from "../strip-ansi";

import { toggleButtonOf } from "./chatbot-dom";
import { diffLineText, diffLines, splitLines } from "./diff-lines";
import { OutputBlock } from "./output-block";
import {
  StepPresentation,
  ToolCallEntry,
  hasOutput,
  shownToolKind,
  stepPresentation,
} from "./transcript-items";

const KEY = "agentic.agentRun.transcript";

/**
 * Lets a toggle's title shrink within its row, so the text inside it can end
 * in an ellipsis (`textTruncate`).
 */
export const TITLE_CLASS = `${displayStyles.displayFlex} ${sizingStyles.minWidth}`;

/**
 * Whether the element's text is cut by its ellipsis, kept up to date as
 * the element resizes.
 */
const useIsTruncated = (ref: React.RefObject<HTMLElement>, text: string) => {
  const [isTruncated, setIsTruncated] = React.useState(false);
  React.useEffect(() => {
    const element = ref.current;
    if (element == null) return;
    const measure = () =>
      setIsTruncated(element.scrollWidth > element.clientWidth);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref, text]);
  return isTruncated;
};

/**
 * The tool call's toggle: status icon, the kind when the title does not say
 * it, the title on one line, and the status in words. The whole title is
 * the button's text, so screen readers read all of it; a cut title shows
 * whole in a tooltip on hover and on keyboard focus of the toggle. A
 * repeated title ends in its number for screen readers only, so the call's
 * section has a name of its own.
 */
const ToolCallToggle: React.FC<{
  entry: ToolCallEntry;
  presentation: StepPresentation;
  repeatLabel?: string;
}> = ({ entry, presentation, repeatLabel }) => {
  const { t } = useTranslation();
  const titleRef = React.useRef<HTMLSpanElement>(null);
  const isTruncated = useIsTruncated(titleRef, entry.title);
  // The toggle button is the chatbot's (ExpandableSection inside
  // ToolResponse): PF Truncate would measure the button's parent and make
  // the title focusable inside the button, so the tooltip is our own. It
  // reads the button after each commit, before the tooltip's effects run.
  const toggleRef = React.useRef<HTMLElement | null>(null);
  React.useLayoutEffect(() => {
    toggleRef.current = toggleButtonOf(titleRef.current);
  });
  const kind = shownToolKind(entry);
  const StatusIcon = presentation.icon;
  return (
    <Flex
      spaceItems={{ default: "spaceItemsSm" }}
      alignItems={{ default: "alignItemsCenter" }}
      // A narrow screen gives the title its own line rather than none.
      flexWrap={{ default: "wrap", md: "nowrap" }}
    >
      <FlexItem>
        <Icon status={presentation.status} isInline>
          <StatusIcon aria-hidden />
        </Icon>
      </FlexItem>
      {kind != null && (
        <FlexItem className={textStyles.textColorSubtle}>
          {t(`${KEY}.toolKind.${kind}`)}
        </FlexItem>
      )}
      <FlexItem className={TITLE_CLASS}>
        <span ref={titleRef} className={textStyles.textTruncate}>
          {entry.title}
        </span>
        {repeatLabel != null && (
          <span className={accessibilityStyles.screenReader}>
            {" "}
            {repeatLabel}
          </span>
        )}
        {isTruncated && (
          <Tooltip
            content={entry.title}
            aria="none"
            aria-live="off"
            triggerRef={toggleRef}
          />
        )}
      </FlexItem>
      <FlexItem>
        <Label isCompact variant="outline" color={presentation.color}>
          {t(`${KEY}.stepStatus.${presentation.label}`)}
        </Label>
      </FlexItem>
    </Flex>
  );
};

/**
 * A tool call's file changes as diffs, then its output. Next to a diff, a
 * one-line output ("The file has been edited.") is a plain sentence, and an
 * output that was only color codes gets no output block.
 */
const ToolCallDetails: React.FC<{
  entry: ToolCallEntry;
  idPrefix: string;
  /** The tool call as screen readers name its output. */
  toolName: string;
  isStageRunning: boolean;
}> = ({ entry, idPrefix, toolName, isStageRunning }) => {
  const { t } = useTranslation();
  const diffs = React.useMemo(
    () =>
      (entry.diffs ?? []).map((change) => ({
        change,
        lines: diffLines(change),
      })),
    [entry.diffs]
  );
  if (!hasOutput(entry)) {
    const isRunning = entry.status === "inProgress" && isStageRunning;
    return (
      <Content component="p" className={textStyles.textColorSubtle}>
        {isRunning ? t(`${KEY}.noOutputYet`) : t(`${KEY}.noOutput`)}
      </Content>
    );
  }
  const output =
    entry.output != null && entry.output !== ""
      ? stripAnsi(entry.output)
      : undefined;
  const isOutputASentence =
    output != null && diffs.length > 0 && splitLines(output).length <= 1;
  return (
    <Stack hasGutter>
      {diffs.map(({ change, lines }, index) => {
        return (
          <StackItem key={`${change.path}-${index}`}>
            <Content
              component="p"
              className={`${textStyles.fontFamilyMonospace} ${textStyles.textBreakWord}`}
            >
              {change.path}
            </Content>
            {lines.length > 0 && (
              <OutputBlock
                id={`${idPrefix}-diff-${index}`}
                text={lines.map(diffLineText).join("\n")}
                diff={lines}
                label={t(`${KEY}.diffLabel`, { path: change.path })}
                copyLabel={t(`${KEY}.copyDiff`, { path: change.path })}
              />
            )}
          </StackItem>
        );
      })}
      {output != null && (
        <StackItem>
          {isOutputASentence ? (
            <Content component="p" className={textStyles.textColorSubtle}>
              {output}
            </Content>
          ) : (
            <OutputBlock
              id={`${idPrefix}-output`}
              text={output}
              label={t(`${KEY}.outputLabel`, { tool: toolName })}
              copyLabel={t(`${KEY}.copyOutput`)}
            />
          )}
        </StackItem>
      )}
    </Stack>
  );
};

export interface ToolCallProps {
  entry: ToolCallEntry;
  isExpanded: boolean;
  onToggle: (event: React.MouseEvent, isExpanded: boolean) => void;
  /** Prefix of the ids inside the card. */
  idPrefix: string;
  toggleId: string;
  isStageRunning: boolean;
  /** Which call with this title it is, from the second on (`repeatNumbers`). */
  repeat?: number;
}

/** A tool call as a card whose toggle expands to its output. */
export const ToolCall: React.FC<ToolCallProps> = ({
  entry,
  isExpanded,
  onToggle,
  idPrefix,
  toggleId,
  isStageRunning,
  repeat,
}) => {
  const { t } = useTranslation();
  const repeatLabel =
    repeat != null ? t(`${KEY}.repeatNumber`, { number: repeat }) : undefined;
  return (
    <ToolResponse
      toggleContent={
        <ToolCallToggle
          entry={entry}
          presentation={stepPresentation(entry.status, isStageRunning)}
          repeatLabel={repeatLabel}
        />
      }
      // Rendered only when open: a collapsed card holds no code block,
      // copy button or output.
      body={
        isExpanded ? (
          <ToolCallDetails
            entry={entry}
            idPrefix={idPrefix}
            toolName={
              repeatLabel != null
                ? `${entry.title} ${repeatLabel}`
                : entry.title
            }
            isStageRunning={isStageRunning}
          />
        ) : undefined
      }
      expandableSectionProps={{ isExpanded, onToggle, toggleId }}
    />
  );
};
