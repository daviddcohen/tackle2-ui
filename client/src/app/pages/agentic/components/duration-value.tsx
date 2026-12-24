import * as React from "react";
import { useTranslation } from "react-i18next";

import { RunStatus, durationFallbackKey } from "@app/agentic";
import { EmptyTextMessage } from "@app/components/EmptyTextMessage";
import { formatDuration } from "@app/utils/agentic";

/** Without a duration, the text says why for its `phase`. */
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
