import * as React from "react";
import { useTranslation } from "react-i18next";

import { RunStatus, durationFallbackKey } from "@app/agentic";
import { EmptyTextMessage } from "@app/components/EmptyTextMessage";
import { formatDuration } from "@app/utils/agentic";

/**
 * How long a run, a stage or an agent run has taken (`seconds`), or, when
 * that cannot be read, why for its `phase`: not started, not finished, or
 * unavailable once it ended without its times.
 */
export const DurationValue: React.FC<{
  seconds: number | undefined;
  phase: RunStatus;
}> = ({ seconds, phase }) => {
  const { t } = useTranslation();
  return seconds != null ? (
    <>{formatDuration(seconds)}</>
  ) : (
    <EmptyTextMessage message={t(durationFallbackKey(phase))} />
  );
};
