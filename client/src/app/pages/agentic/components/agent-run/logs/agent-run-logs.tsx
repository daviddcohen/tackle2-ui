/**
 * Logs view of a stage: the pod log of its agent run, per container or all
 * containers merged, live while the pod runs and saved once it is gone.
 *
 * Following: while the log is live the view follows its end, so each update
 * shows the newest line. Scrolling up (or searching) pauses following and
 * keeps the reader's place as lines arrive; "Resume following" goes back to
 * the end. A saved log opens at its last line.
 *
 * Layout: given a `height`, the whole view (toolbar, status line and log)
 * is that tall, and the log viewer gets the rest after the toolbar and the
 * status line as its `height`. Without one it fills the height of its
 * parent, which must then have a definite height.
 */
import * as React from "react";
import { saveAs } from "file-saver";
import { useTranslation } from "react-i18next";
import {
  Divider,
  MenuToggle,
  Select,
  SelectList,
  SelectOption,
} from "@patternfly/react-core";
import sizingStyles from "@patternfly/react-styles/css/utilities/Sizing/sizing";

import { RunStatus, StageAgentRun } from "@app/agentic";

import { useBodyHeight } from "../use-body-height";

import {
  ALL_CONTAINERS,
  LogContainerChoice,
  MAIN_CONTAINER,
  logFileName,
  logFileText,
} from "./agent-run-logs-helpers";
import { LogPanel } from "./log-panel";
import { LOG_VIEWER_BODY_CLASS } from "./log-viewer-dom";
import { useShownLog } from "./use-shown-log";

export interface AgentRunLogsProps {
  agentRun: StageAgentRun;
  phase: RunStatus;
  /** Height of the whole view in pixels; default: its parent's height. */
  height?: number;
  /**
   * Someone asked to see the log: `focus` ("View logs") focuses the log
   * region and scrolls it into view, `scroll` (a link that opened the page
   * on its logs) only scrolls it into view. Then `onFocused` is called.
   */
  focusRequest?: "focus" | "scroll";
  onFocused?: () => void;
}

export const AgentRunLogs: React.FC<AgentRunLogsProps> = ({
  agentRun,
  phase,
  height,
  focusRequest,
  onFocused,
}) => {
  const { t } = useTranslation();
  const [pickedContainer, setPickedContainer] =
    React.useState<LogContainerChoice>();
  const [isSelectOpen, setIsSelectOpen] = React.useState(false);
  const [isWrapped, setIsWrapped] = React.useState(false);
  const regionRef = React.useRef<HTMLDivElement>(null);
  const logHeight = useBodyHeight(height, regionRef, LOG_VIEWER_BODY_CLASS);
  const { choice, main, shown } = useShownLog(agentRun, phase, pickedContainer);
  const { containers } = agentRun;

  // "View logs": the reader lands on the log, not on the link they left.
  // Focus moves at once; the scroll waits until the log has loaded, since
  // the page may not be tall enough to bring it to the top before.
  const isShownLoading = shown.isLoading;
  React.useEffect(() => {
    if (focusRequest == null) return;
    const region = regionRef.current;
    if (focusRequest === "focus") region?.focus({ preventScroll: true });
    if (isShownLoading) return;
    region?.scrollIntoView?.({ block: "start" });
    onFocused?.();
  }, [focusRequest, onFocused, isShownLoading]);

  const knownLabels: Record<string, string> = {
    [MAIN_CONTAINER]: t("agentic.agentRun.logs.containerAgent"),
    "skill-loader": t("agentic.agentRun.logs.containerSkillLoader"),
  };
  const knownHelp: Record<string, string> = {
    "skill-loader": t("agentic.agentRun.logs.containerSkillLoaderHelp"),
  };
  const labelOf = (container: LogContainerChoice) =>
    container === ALL_CONTAINERS
      ? t("agentic.agentRun.logs.containerAll")
      : (knownLabels[container] ?? container);

  const containerSelect = (
    <Select
      isOpen={isSelectOpen}
      onOpenChange={setIsSelectOpen}
      selected={choice}
      onSelect={(_event, value) => {
        setPickedContainer(String(value));
        setIsSelectOpen(false);
      }}
      toggle={(toggleRef) => (
        <MenuToggle
          ref={toggleRef}
          aria-label={t("agentic.agentRun.logs.containerToggle", {
            container: labelOf(choice),
          })}
          onClick={() => setIsSelectOpen(!isSelectOpen)}
          isExpanded={isSelectOpen}
        >
          {labelOf(choice)}
        </MenuToggle>
      )}
    >
      <SelectList aria-label={t("agentic.agentRun.logs.containers")}>
        {[...containers]
          // The main container first: it is the one the view opens on.
          .sort((a, b) => Number(b === main) - Number(a === main))
          .map((container) => (
            <SelectOption
              key={container}
              value={container}
              description={knownHelp[container]}
            >
              {labelOf(container)}
            </SelectOption>
          ))}
        {containers.length > 1 && (
          <>
            <Divider component="li" />
            <SelectOption
              value={ALL_CONTAINERS}
              description={t("agentic.agentRun.logs.containerAllHelp", {
                containers: containers.map(labelOf).join(", "),
              })}
            >
              {labelOf(ALL_CONTAINERS)}
            </SelectOption>
          </>
        )}
      </SelectList>
    </Select>
  );

  const logLabel = t("agentic.agentRun.logs.logLabel", {
    container: labelOf(choice),
  });

  const download = () => {
    saveAs(
      new Blob([logFileText(shown.lines)], {
        type: "text/plain;charset=utf-8",
      }),
      logFileName(agentRun.name, choice)
    );
  };

  const panel = (
    <LogPanel
      // A new container (or agent run) starts following from its end again.
      key={`${agentRun.name}/${choice}`}
      regionRef={regionRef}
      logLabel={logLabel}
      log={shown}
      podName={agentRun.podName}
      logHeight={logHeight}
      containerSelect={containerSelect}
      isWrapped={isWrapped}
      onWrapChange={setIsWrapped}
      onDownload={download}
    />
  );

  // One region for every state of the log (and every container), so focus
  // moved here stays when the log loads or the container changes.
  return (
    <div
      ref={regionRef}
      role="region"
      aria-label={logLabel}
      // "View logs" moves focus here.
      tabIndex={-1}
      className={height == null ? sizingStyles.h_100 : undefined}
    >
      {panel}
    </div>
  );
};
