import * as React from "react";
import { saveAs } from "file-saver";
import { useTranslation } from "react-i18next";
import {
  Divider,
  MenuToggle,
  Select,
  SelectGroup,
  SelectList,
  SelectOption,
} from "@patternfly/react-core";

import { RunStatus, StageAgentRun } from "@app/agentic";

import { FILLS_FULL_HEIGHT_VIEW } from "../full-height-view";

import {
  ALL_CONTAINERS,
  LogContainerChoice,
  MAIN_CONTAINER,
  logFileName,
  logFileText,
} from "./agent-run-logs-helpers";
import { LogPanel } from "./log-panel";
import { showsLogLines, useShownLog } from "./use-shown-log";

export interface AgentRunLogsProps {
  agentRun: StageAgentRun;
  phase: RunStatus;
  /**
   * "View logs" moves focus to the log and scrolls to it. A link that opened
   * the page on its logs only scrolls. `onFocused` is called after either.
   */
  focusRequest?: "focus" | "scroll";
  onFocused?: () => void;
}

export const AgentRunLogs: React.FC<AgentRunLogsProps> = ({
  agentRun,
  phase,
  focusRequest,
  onFocused,
}) => {
  const { t } = useTranslation();
  const [pickedContainer, setPickedContainer] =
    React.useState<LogContainerChoice>();
  const [isSelectOpen, setIsSelectOpen] = React.useState(false);
  const [isWrapped, setIsWrapped] = React.useState(false);
  const regionRef = React.useRef<HTMLDivElement>(null);
  const { choice, main, shown } = useShownLog(agentRun, phase, pickedContainer);
  const { containers } = agentRun;

  // Focus moves at once, but the scroll waits until the log has loaded, because
  // the page may be too short before.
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
    [MAIN_CONTAINER]: t("terms.agent"),
    "skill-loader": t("agentic.agentRun.logs.containerSkillLoader"),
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
      {/* The list needs a group too, or the one beside it squeezes it flat. */}
      <SelectGroup>
        <SelectList aria-label={t("agentic.agentRun.logs.containers")}>
          {[...containers]
            // The main container comes first, because the view opens on it.
            .sort((a, b) => Number(b === main) - Number(a === main))
            .map((container) => (
              <SelectOption key={container} value={container}>
                {labelOf(container)}
              </SelectOption>
            ))}
        </SelectList>
      </SelectGroup>
      {containers.length > 1 && (
        <>
          <Divider />
          <SelectGroup>
            <SelectList aria-label={labelOf(ALL_CONTAINERS)}>
              <SelectOption value={ALL_CONTAINERS}>
                {labelOf(ALL_CONTAINERS)}
              </SelectOption>
            </SelectList>
          </SelectGroup>
        </>
      )}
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
      // Another log starts at its end and follows again.
      key={`${agentRun.name}/${choice}`}
      regionRef={regionRef}
      logLabel={logLabel}
      log={shown}
      containerSelect={containerSelect}
      isWrapped={isWrapped}
      onWrapChange={setIsWrapped}
      onDownload={download}
    />
  );

  // Every state shares this one element, so that focus stays when the log
  // loads.
  return (
    <div
      ref={regionRef}
      role="region"
      aria-label={logLabel}
      tabIndex={-1}
      className={showsLogLines(shown) ? FILLS_FULL_HEIGHT_VIEW : undefined}
    >
      {panel}
    </div>
  );
};
