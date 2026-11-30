import * as React from "react";
import { isAxiosError } from "axios";
import { Trans, useTranslation } from "react-i18next";
import {
  Alert,
  AlertActionLink,
  Bullseye,
  Button,
  Checkbox,
  Content,
  EmptyState,
  SearchInput,
  Spinner,
  Stack,
  StackItem,
  Toolbar,
  ToolbarContent,
  ToolbarGroup,
  ToolbarItem,
} from "@patternfly/react-core";
import { DownloadIcon, PauseIcon, PlayIcon } from "@patternfly/react-icons";
import {
  LogViewer,
  LogViewerSearch,
  LogViewerToolbarContext,
} from "@patternfly/react-log-viewer";
import { css } from "@patternfly/react-styles";
import spacingStyles from "@patternfly/react-styles/css/utilities/Spacing/spacing";
import textStyles from "@patternfly/react-styles/css/utilities/Text/text";

import { getAxiosErrorMessage } from "@app/utils/utils";

import { useLogViewerHeight } from "../full-height-view";
import { UpdatedAgo } from "../live-status";

import {
  MappedLines,
  displayLogLine,
  mapAppended,
} from "./agent-run-logs-helpers";
import { useLogFollow } from "./use-log-follow";
import { ShownLog, showsLogLines } from "./use-shown-log";

/** How each toolbar group wraps: see the toolbar. */
const ROW_WRAP = { default: "wrap", md: "nowrap" } as const;

/**
 * `lines.map(map)`, mapping only the lines that changed since the last
 * render (state adjusted while rendering).
 */
const useMappedLines = (lines: string[], map: (line: string) => string) => {
  const [cache, setCache] = React.useState<MappedLines<string>>();
  if (cache?.input === lines) return cache.output;
  const output = mapAppended(cache, lines, map);
  setCache({ input: lines, output });
  return output;
};

/**
 * "Wrap lines". It sits in the log viewer's toolbar, so it can read the
 * current search match and hand it over with the new setting.
 */
const WrapLinesCheckbox: React.FC<{
  id: string;
  isChecked: boolean;
  onChange: (isChecked: boolean, matchRow?: number) => void;
}> = ({ id, isChecked, onChange }) => {
  const { t } = useTranslation();
  // Null outside a LogViewer (the toolbar of an empty or loading log),
  // though the context's type says it never is
  // (patternfly/react-log-viewer#91).
  const search = React.useContext(LogViewerToolbarContext) as React.ContextType<
    typeof LogViewerToolbarContext
  > | null;
  const hasMatch =
    search != null &&
    search.searchedInput !== "" &&
    search.searchedWordIndexes.some((match) => match.rowIndex >= 0);
  return (
    <Checkbox
      id={id}
      label={t("agentic.agentRun.logs.wrapLines")}
      isChecked={isChecked}
      onChange={(_event, checked) =>
        onChange(checked, hasMatch ? search?.rowInFocus.rowIndex : undefined)
      }
    />
  );
};

export interface LogPanelProps {
  /** The log region around the panel. */
  regionRef: React.RefObject<HTMLElement>;
  /** Accessible name of the log ("Agent log"), also for its scroller. */
  logLabel: string;
  log: ShownLog;
  podName?: string;
  containerSelect: React.ReactNode;
  isWrapped: boolean;
  onWrapChange: (isWrapped: boolean) => void;
  onDownload: () => void;
}

/**
 * The log of one container (or all of them) with its toolbar and status
 * line, or the state that stands in for it: the error, "not found",
 * loading, or empty.
 */
export const LogPanel: React.FC<LogPanelProps> = ({
  regionRef,
  logLabel,
  log,
  podName,
  containerSelect,
  isWrapped,
  onWrapChange,
  onDownload,
}) => {
  const { t } = useTranslation();
  const wrapId = React.useId();
  const lineCount = log.lines.length;
  const hasLines = lineCount > 0;
  const showsLog = showsLogLines(log);
  const logHeight = useLogViewerHeight(regionRef, showsLog);
  const {
    isFollowing,
    setIsFollowing,
    listRef,
    onScroll,
    keepPlace,
    scrollToRow,
  } = useLogFollow({ lineCount, logHeight, regionRef, logLabel });
  // Tabs expanded and spaces kept for display only; Download saves the
  // raw lines.
  const displayedLines = useMappedLines(log.lines, displayLogLine);
  const { isLive } = log;

  const statusLine = (
    <Content
      component="small"
      className={css(textStyles.textColorSubtle, spacingStyles.mbSm)}
    >
      {/* Only state changes are announced: the ticking time is outside. */}
      <span aria-live="polite">
        {isLive ? (
          podName != null ? (
            <Trans
              i18nKey="agentic.agentRun.logs.statusLive"
              values={{ pod: podName }}
              components={{
                pod: <span className={textStyles.fontFamilyMonospace} />,
              }}
            />
          ) : (
            t("agentic.agentRun.logs.statusLiveNoPod")
          )
        ) : (
          t("agentic.agentRun.logs.statusSaved")
        )}
        {isLive && !isFollowing && (
          <> {t("agentic.agentRun.logs.statusPaused")}</>
        )}
      </span>
      {isLive && log.lastUpdatedAt != null && (
        <>
          {" "}
          <UpdatedAgo updatedAt={log.lastUpdatedAt} />
        </>
      )}{" "}
      {t("agentic.agentRun.logs.timesInUtc")}
    </Content>
  );

  const errorAlert =
    log.error != null ? (
      <Alert
        variant="danger"
        isInline
        className={spacingStyles.mbSm}
        title={t("agentic.agentRun.logs.loadFailed")}
        actionLinks={
          <AlertActionLink onClick={log.refetch}>
            {t("agentic.agentRun.tryAgain")}
          </AlertActionLink>
        }
      >
        {isAxiosError(log.error) ? getAxiosErrorMessage(log.error) : null}
      </Alert>
    ) : null;

  const searchLabel = t("agentic.agentRun.logs.search");
  const toolbar = (
    <Toolbar inset={{ default: "insetNone" }}>
      <ToolbarContent>
        {/*
         * The log viewer keeps its toolbar groups on one line, so below md
         * each group wraps its own items instead of running off the screen.
         * From md up the row stays one row, its search box shrinking to fit.
         */}
        <ToolbarGroup rowWrap={ROW_WRAP}>
          <ToolbarItem>{containerSelect}</ToolbarItem>
          <ToolbarItem>
            {showsLog ? (
              <LogViewerSearch
                placeholder={searchLabel}
                aria-label={searchLabel}
                minSearchChars={2}
                // Following would scroll away from the match.
                onChange={(_event, value) => {
                  if (value !== "") setIsFollowing(false);
                }}
                onNextClick={() => setIsFollowing(false)}
                onPreviousClick={() => setIsFollowing(false)}
              />
            ) : (
              <SearchInput
                placeholder={searchLabel}
                aria-label={searchLabel}
                isDisabled
              />
            )}
          </ToolbarItem>
        </ToolbarGroup>
        <ToolbarGroup align={{ default: "alignEnd" }} rowWrap={ROW_WRAP}>
          <ToolbarItem alignSelf="center">
            <WrapLinesCheckbox
              id={wrapId}
              isChecked={isWrapped}
              onChange={(checked, matchRow) => {
                // Wrapping rebuilds the list at its top: keep the place.
                keepPlace(matchRow);
                onWrapChange(checked);
              }}
            />
          </ToolbarItem>
          {isLive && (
            <ToolbarItem>
              <Button
                variant="link"
                icon={isFollowing ? <PauseIcon /> : <PlayIcon />}
                onClick={() => setIsFollowing(!isFollowing)}
              >
                {isFollowing
                  ? t("agentic.agentRun.logs.pauseFollowing")
                  : t("agentic.agentRun.logs.resumeFollowing")}
              </Button>
            </ToolbarItem>
          )}
          <ToolbarItem>
            <Button
              variant="link"
              icon={<DownloadIcon />}
              onClick={onDownload}
              isDisabled={!hasLines}
            >
              {t("agentic.agentRun.download")}
            </Button>
          </ToolbarItem>
        </ToolbarGroup>
      </ToolbarContent>
    </Toolbar>
  );

  if (showsLog) {
    return (
      <LogViewer
        ref={listRef}
        data={displayedLines}
        theme="dark"
        hasLineNumbers
        isTextWrapped={isWrapped}
        height="100%"
        // LogViewer is memoized and sizes its list to its body's height
        // while it renders: the observed height is a prop of its own, so it
        // renders again at every new height, whatever else changes.
        data-body-height={logHeight}
        toolbar={toolbar}
        header={
          <>
            {errorAlert}
            {statusLine}
          </>
        }
        scrollToRow={scrollToRow}
        onScroll={onScroll}
      />
    );
  }

  let state: React.ReactNode;
  if (errorAlert != null) {
    state = errorAlert;
  } else if (log.isNotFound) {
    state = (
      <EmptyState
        variant="sm"
        headingLevel="h2"
        titleText={t("agentic.agentRun.logs.notFound")}
      />
    );
  } else if (log.isLoading) {
    state = (
      <Bullseye>
        <Spinner size="xl" aria-label={t("agentic.agentRun.logs.loading")} />
      </Bullseye>
    );
  } else {
    state = (
      <EmptyState
        variant="sm"
        headingLevel="h2"
        titleText={
          isLive
            ? t("agentic.agentRun.logs.emptyLive")
            : t("agentic.agentRun.logs.emptySaved")
        }
      />
    );
  }

  return (
    <Stack>
      <StackItem className={spacingStyles.mbSm}>{toolbar}</StackItem>
      <StackItem>{statusLine}</StackItem>
      <StackItem isFilled>{state}</StackItem>
    </Stack>
  );
};
