import * as React from "react";
import { isAxiosError } from "axios";
import { useTranslation } from "react-i18next";
import {
  Alert,
  AlertActionLink,
  Bullseye,
  Button,
  Checkbox,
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
import spacingStyles from "@patternfly/react-styles/css/utilities/Spacing/spacing";

import { getAxiosErrorMessage } from "@app/utils/utils";

import { useLogViewerHeight } from "../full-height-view";

import { displayLogLine } from "./agent-run-logs-helpers";
import { useLogFollow } from "./use-log-follow";
import { ShownLog, showsLogLines } from "./use-shown-log";

const ROW_WRAP = { default: "wrap", md: "nowrap" } as const;

/**
 * Keeps the spaces of a line that does not wrap (patternfly/react-log-viewer#77
 * and #85). LogViewer passes `style` on, but its props do not name it.
 */
const KEEP_SPACES = {
  style: { "--pf-v6-c-log-viewer--m-nowrap__text--WhiteSpace": "pre" },
};

/**
 * Inside LogViewer's toolbar this can read the current search match, which is
 * the place to keep when wrapping changes.
 */
const WrapLinesCheckbox: React.FC<{
  id: string;
  isChecked: boolean;
  onChange: (isChecked: boolean, matchRow?: number) => void;
}> = ({ id, isChecked, onChange }) => {
  const { t } = useTranslation();
  // The context is null outside a LogViewer, whatever its type says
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

/**
 * LogViewer reads a match with "<" or "&" as HTML. Such a search still finds
 * and counts its lines, but the rows do not highlight it.
 */
const LogSearchProvider: React.FC<React.PropsWithChildren> = ({ children }) => {
  const search = React.useContext(LogViewerToolbarContext);
  const [withheldSearch, setWithheldSearch] = React.useState("");
  const setSearchedInput = (input: string) => {
    const isWithheld = /[<&]/.test(input);
    setWithheldSearch(isWithheld ? input : "");
    search.setSearchedInput(isWithheld ? "" : input);
  };
  const searchedInput = withheldSearch || search.searchedInput;
  return (
    <LogViewerToolbarContext.Provider
      value={{ ...search, searchedInput, setSearchedInput }}
    >
      {children}
    </LogViewerToolbarContext.Provider>
  );
};

export interface LogPanelProps {
  regionRef: React.RefObject<HTMLElement>;
  /** The name of the log for screen readers. */
  logLabel: string;
  log: ShownLog;
  containerSelect: React.ReactNode;
  isWrapped: boolean;
  onWrapChange: (isWrapped: boolean) => void;
  onDownload: () => void;
}

export const LogPanel: React.FC<LogPanelProps> = ({
  regionRef,
  logLabel,
  log,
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
  // Only the view changes the lines. Download saves them as they are.
  const displayedLines = React.useMemo(
    () => log.lines.map(displayLogLine),
    [log.lines]
  );
  const { isLive } = log;

  const errorAlert =
    log.error != null ? (
      <Alert
        component="h2"
        variant="danger"
        isInline
        className={spacingStyles.mbSm}
        title={t("agentic.agentRun.logs.loadFailed")}
        actionLinks={
          <AlertActionLink onClick={log.refetch}>
            {t("agentic.fetchError.tryAgain")}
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
        {/* LogViewer keeps each toolbar group on one line, which would run
            off a narrow screen. */}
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
        // The other way to measure a row would render the log as HTML.
        fastRowHeightEstimationLimit={Infinity}
        {...KEEP_SPACES}
        height="100%"
        // LogViewer is memoized and measures its body only when it renders, so
        // a new height has to reach it as a prop.
        data-body-height={logHeight}
        toolbar={<LogSearchProvider>{toolbar}</LogSearchProvider>}
        header={errorAlert}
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
    let titleText = t("agentic.agentRun.logs.emptySaved");
    if (isLive) titleText = t("agentic.agentRun.logs.emptyLive");
    else if (log.isNotRecorded) {
      titleText = t("agentic.agentRun.logs.notRecorded");
    }
    state = <EmptyState variant="sm" headingLevel="h2" titleText={titleText} />;
  }

  return (
    <Stack>
      <StackItem className={spacingStyles.mbSm}>{toolbar}</StackItem>
      <StackItem isFilled>{state}</StackItem>
    </Stack>
  );
};
