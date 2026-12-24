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
import { splitLines } from "./diff-lines";
import { DiffBlock, OutputBlock } from "./output-block";
import {
  StepPresentation,
  ToolCallEntry,
  hasOutput,
  shownToolKind,
  stepPresentation,
} from "./transcript-items";

const KEY = "agentic.agentRun.transcript";

/** Lets the title shrink in its row, so that it can end in an ellipsis. */
export const TITLE_CLASS = `${displayStyles.displayFlex} ${sizingStyles.minWidth}`;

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
 * The toggle of a tool call. A repeated title gets a number for screen readers,
 * which list the calls by name.
 */
const ToolCallToggle: React.FC<{
  entry: ToolCallEntry;
  presentation: StepPresentation;
  repeatLabel?: string;
}> = ({ entry, presentation, repeatLabel }) => {
  const { t } = useTranslation();
  const titleRef = React.useRef<HTMLSpanElement>(null);
  const isTruncated = useIsTruncated(titleRef, entry.title);
  // PatternFly's Truncate would add a second focus stop inside the button, so
  // this is a tooltip on the button itself.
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
      // On a narrow screen the title gets its own line.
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
 * The file changes of a tool call, then its output. After a diff, an output of
 * one line such as "The file has been edited." reads as a sentence.
 */
const ToolCallDetails: React.FC<{
  entry: ToolCallEntry;
  idPrefix: string;
  toolName: string;
  isStageRunning: boolean;
}> = ({ entry, idPrefix, toolName, isStageRunning }) => {
  const { t } = useTranslation();
  const diffs = entry.diffs ?? [];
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
      {diffs.map((change, index) => (
        <StackItem key={`${change.path}-${index}`}>
          <Content
            component="p"
            className={`${textStyles.fontFamilyMonospace} ${textStyles.textBreakWord}`}
          >
            {change.path}
          </Content>
          <DiffBlock id={`${idPrefix}-diff-${index}`} {...change} />
        </StackItem>
      ))}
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
  idPrefix: string;
  toggleId: string;
  isStageRunning: boolean;
  /** Counts the calls with this title, from the second one on. */
  repeat?: number;
}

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
      // A closed card renders nothing, because a transcript can hold many of
      // them.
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
