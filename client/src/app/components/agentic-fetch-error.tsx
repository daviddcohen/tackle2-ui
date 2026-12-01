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
  EmptyStateVariant,
} from "@patternfly/react-core";
import { ExclamationCircleIcon } from "@patternfly/react-icons";

import { isAgenticRbacError } from "@app/utils/agentic";

/** Answers of a proxy or route in front of the Hub when the Hub is down. */
const UNREACHABLE_STATUSES = new Set([502, 503, 504]);

/**
 * The message the server sent: the Hub's `{ "error": ... }` (or `message`,
 * `detail`), or a plain text body. An HTML page (a router's or a proxy's
 * error page) is no message.
 */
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

/** What the UI can tell about a failed read. */
export interface FetchFailure {
  /** No answer, or a 502, 503 or 504: the Hub could not be reached. */
  isUnreachable: boolean;
  /** The Hub's ServiceAccount is denied on the `konveyor.io` resources. */
  isRbac: boolean;
  /** The HTTP status, when the request was answered. */
  status?: number;
  /** What the server said, or the error's own message; none for no answer. */
  message?: string;
  /** Whether `message` came from a server answer. */
  isServerResponse: boolean;
}

export const describeFetchFailure = (error: unknown): FetchFailure => {
  if (!isAxiosError(error)) {
    return {
      isUnreachable: false,
      isRbac: false,
      message: error instanceof Error ? error.message : String(error),
      isServerResponse: false,
    };
  }
  const status = error.response?.status;
  const serverMessage = serverMessageOf(error);
  const isUnreachable = status == null || UNREACHABLE_STATUSES.has(status);
  return {
    isUnreachable,
    isRbac: isAgenticRbacError(error),
    status,
    // Without a message of its own, an unreachable Hub is said in words; any
    // other answer keeps at least its status ("... status code 500").
    message: serverMessage ?? (isUnreachable ? undefined : error.message),
    isServerResponse: status != null,
  };
};

/**
 * The words under an error title: the RBAC hint, then the server's answer
 * with its status, or the connection sentence when nothing answered.
 */
export const FetchFailureDetail: React.FC<{ failure: FetchFailure }> = ({
  failure,
}) => {
  const { t } = useTranslation();
  const { isRbac, status, message, isServerResponse } = failure;
  return (
    <>
      {isRbac && <p>{t("agentic.fetchError.rbacHint")}</p>}
      {message == null ? (
        <p>{t("agentic.fetchError.unreachable")}</p>
      ) : isServerResponse ? (
        <p>
          <strong>
            {status != null
              ? t("agentic.fetchError.serverResponseStatus", { status })
              : t("agentic.fetchError.serverResponse")}
          </strong>{" "}
          <code>{message}</code>
        </p>
      ) : (
        <p>{message}</p>
      )}
    </>
  );
};

/** The title of a failed read's error state. */
export const useFetchFailureTitle = (failure: FetchFailure) => {
  const { t } = useTranslation();
  return failure.isRbac
    ? t("agentic.fetchError.rbacTitle")
    : failure.isUnreachable
      ? t("message.unableToConnect")
      : t("agentic.fetchError.title");
};

export interface AgenticFetchErrorProps {
  /** The error of the failed `useFetch*` agentic query. */
  error: unknown;
  /**
   * Reads again. A query that never loaded stops polling once it fails, so
   * this is how the page recovers without a reload.
   */
  onRetry?: () => void;
}

/**
 * The error state of an agentic page, table or tab whose read failed. Unlike
 * the generic `StateError` it shows what the Hub answered (status and
 * message), so a misconfigured cluster can be diagnosed from the browser,
 * names the fix when the Hub's own ServiceAccount is denied by RBAC, and
 * offers Try again. "Unable to connect" stays for a Hub that could not be
 * reached.
 */
export const AgenticFetchError: React.FC<AgenticFetchErrorProps> = ({
  error,
  onRetry,
}) => {
  const { t } = useTranslation();
  const failure = describeFetchFailure(error);
  const title = useFetchFailureTitle(failure);
  return (
    <EmptyState
      headingLevel="h2"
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
  /** What could not be read or refreshed. */
  title: string;
  className?: string;
}

/**
 * An inline warning for a failed agentic read that does not empty the page:
 * the page keeps what it shows (rows read earlier, or the rest of the
 * inventory), and the alert says what failed, with the Hub's answer and Try
 * again. Its title is an h2, as the page's other alerts.
 */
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
