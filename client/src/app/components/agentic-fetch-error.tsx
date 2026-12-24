import * as React from "react";
import { AxiosError, isAxiosError } from "axios";
import { useTranslation } from "react-i18next";
import {
  Alert,
  AlertActionLink,
  AlertProps,
  Button,
  EmptyState,
  EmptyStateActions,
  EmptyStateBody,
  EmptyStateFooter,
  EmptyStateProps,
  EmptyStateVariant,
} from "@patternfly/react-core";
import { ExclamationCircleIcon } from "@patternfly/react-icons";

import { isAgenticRbacError } from "@app/utils/agentic";

/** A proxy in front of the Hub answers with these when the Hub is down. */
const UNREACHABLE_STATUSES = new Set([502, 503, 504]);

/** The Hub's own message. An HTML page comes from a proxy and is not one. */
const serverMessageOf = (error: AxiosError): string | undefined => {
  const data: unknown = error.response?.data;
  const text =
    typeof data === "string"
      ? data
      : data != null && typeof data === "object"
        ? ["message", "error", "detail"]
            .map((key) => (data as Record<string, unknown>)[key])
            .find((value): value is string => typeof value === "string")
        : undefined;
  const trimmed = text?.trim();
  return trimmed != null && trimmed !== "" && !trimmed.startsWith("<")
    ? trimmed
    : undefined;
};

interface FetchFailure {
  isUnreachable: boolean;
  /** The Hub's ServiceAccount may not read the `konveyor.io` resources. */
  isRbac: boolean;
  status?: number;
  message?: string;
}

const describeFetchFailure = (error: unknown): FetchFailure => {
  if (!isAxiosError(error)) {
    return {
      isUnreachable: false,
      isRbac: false,
      message: error instanceof Error ? error.message : String(error),
    };
  }
  const status = error.response?.status;
  const serverMessage = serverMessageOf(error);
  const isUnreachable = status == null || UNREACHABLE_STATUSES.has(status);
  return {
    isUnreachable,
    isRbac: isAgenticRbacError(error),
    status,
    message: serverMessage ?? (isUnreachable ? undefined : error.message),
  };
};

const FetchFailureDetail: React.FC<{ failure: FetchFailure }> = ({
  failure,
}) => {
  const { t } = useTranslation();
  const { isRbac, status, message } = failure;
  return (
    <>
      {isRbac && <p>{t("agentic.fetchError.rbacHint")}</p>}
      {message == null ? (
        <p>{t("agentic.fetchError.unreachable")}</p>
      ) : status != null ? (
        <p>
          <strong>
            {t("agentic.fetchError.serverResponseStatus", { status })}
          </strong>{" "}
          <code>{message}</code>
        </p>
      ) : (
        <p>{message}</p>
      )}
    </>
  );
};

const useFetchFailureTitle = (failure: FetchFailure) => {
  const { t } = useTranslation();
  return failure.isRbac
    ? t("agentic.fetchError.rbacTitle")
    : failure.isUnreachable
      ? t("message.unableToConnect")
      : t("agentic.fetchError.title");
};

export interface AgenticFetchErrorProps {
  error: unknown;
  /**
   * A query whose first load failed no longer polls, so the page needs this to
   * recover.
   */
  onRetry?: () => void;
  /** Use "h1" where the page has no other heading. */
  headingLevel?: EmptyStateProps["headingLevel"];
}

/**
 * Shows what the Hub answered, so a wrong cluster set-up can be found from the
 * browser.
 */
export const AgenticFetchError: React.FC<AgenticFetchErrorProps> = ({
  error,
  onRetry,
  headingLevel = "h2",
}) => {
  const { t } = useTranslation();
  const failure = describeFetchFailure(error);
  const title = useFetchFailureTitle(failure);
  return (
    <EmptyState
      role="alert"
      headingLevel={headingLevel}
      icon={ExclamationCircleIcon}
      titleText={title}
      variant={EmptyStateVariant.sm}
      status="danger"
    >
      <EmptyStateBody>
        <FetchFailureDetail failure={failure} />
      </EmptyStateBody>
      {onRetry != null && (
        <EmptyStateFooter>
          <EmptyStateActions>
            <Button variant="link" onClick={onRetry}>
              {t("agentic.fetchError.tryAgain")}
            </Button>
          </EmptyStateActions>
        </EmptyStateFooter>
      )}
    </EmptyState>
  );
};

export interface AgenticFetchAlertProps extends AgenticFetchErrorProps {
  title: string;
  className?: string;
}

/** A failed read that leaves the rest of the page usable. */
export const AgenticFetchAlert: React.FC<AgenticFetchAlertProps> = ({
  title,
  error,
  onRetry,
  className,
}) => {
  const { t } = useTranslation();
  const actionLinks: AlertProps["actionLinks"] =
    onRetry != null ? (
      <AlertActionLink onClick={onRetry}>
        {t("agentic.fetchError.tryAgain")}
      </AlertActionLink>
    ) : undefined;
  return (
    <Alert
      isInline
      role="alert"
      variant="warning"
      component="h2"
      className={className}
      title={title}
      actionLinks={actionLinks}
    >
      <FetchFailureDetail failure={describeFetchFailure(error)} />
    </Alert>
  );
};
