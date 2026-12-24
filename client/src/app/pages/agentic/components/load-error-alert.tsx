import * as React from "react";
import { useTranslation } from "react-i18next";
import { Alert, AlertActionLink } from "@patternfly/react-core";

import { useRetryWithProgress } from "./use-retry-with-progress";

export interface LoadErrorAlertProps {
  title: string;
  /** Replaces `title` once a retry has failed too. */
  retryFailedTitle?: string;
  titleId?: string;
  hasRetryFailed?: boolean;
  isRetryPending?: boolean;
  onRetry?: () => void;
  isLiveRegion?: boolean;
  titleHeadingLevel?: "h2" | "h3" | "h4";
  children?: React.ReactNode;
}

export const LoadErrorAlert: React.FC<LoadErrorAlertProps> = ({
  title,
  retryFailedTitle,
  titleId,
  hasRetryFailed = false,
  isRetryPending = false,
  onRetry,
  isLiveRegion,
  titleHeadingLevel,
  children,
}) => {
  const { t } = useTranslation();
  const text = hasRetryFailed ? (retryFailedTitle ?? title) : title;
  return (
    <Alert
      variant="danger"
      isInline
      // PatternFly's plain alerts are not meant to hold actions.
      isPlain={onRetry == null}
      isLiveRegion={isLiveRegion}
      component={titleHeadingLevel}
      title={titleId != null ? <span id={titleId}>{text}</span> : text}
      actionLinks={
        onRetry != null ? (
          <AlertActionLink
            isAriaDisabled={isRetryPending}
            isLoading={isRetryPending}
            onClick={onRetry}
          >
            {t("agentic.fetchError.tryAgain")}
          </AlertActionLink>
        ) : undefined
      }
    >
      {children}
    </Alert>
  );
};

/**
 * Keeps the alert and its focused "Try again" in place until the retry
 * settles, because the query clears its error while it reads again.
 */
export const useLoadErrorRetry = (
  fetchError: unknown,
  refetch: () => Promise<{ isError: boolean }>,
  onRecovered: () => void
):
  | Pick<LoadErrorAlertProps, "hasRetryFailed" | "isRetryPending" | "onRetry">
  | undefined => {
  const { retry, isPending, hasFailed, didSucceed, reset } =
    useRetryWithProgress(refetch);
  const isLoaded = fetchError == null && !isPending;
  React.useEffect(() => {
    if (isLoaded) {
      if (didSucceed) {
        onRecovered();
      }
      reset();
    }
  }, [isLoaded, didSucceed, onRecovered, reset]);
  return isLoaded
    ? undefined
    : { hasRetryFailed: hasFailed, isRetryPending: isPending, onRetry: retry };
};
