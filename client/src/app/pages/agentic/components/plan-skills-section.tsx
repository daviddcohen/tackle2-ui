import * as React from "react";
import { useTranslation } from "react-i18next";
import { Alert, AlertActionLink } from "@patternfly/react-core";

import { SkillsByStage } from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { PlanSkillsQuery, planSkillsState } from "@app/queries/agentic";

import { useRetryWithProgress } from "./use-retry-with-progress";

export interface SkillsLoadErrorAlertProps {
  /** A retry failed too: "Skills still could not be loaded." */
  hasRetryFailed?: boolean;
  /** A retry runs: "Try again" shows its progress and cannot be pressed. */
  isRetryPending?: boolean;
  /** Absent: no "Try again". */
  onRetry?: () => void;
  /** Announces a change of title, after a retry. */
  isLiveRegion?: boolean;
  /** The title's heading element (PF's default: `h4`). */
  titleHeadingLevel?: "h2" | "h3" | "h4";
  /** The sentence under the title. */
  children?: React.ReactNode;
}

/** "Skills could not be loaded.", with "Try again" when `onRetry` is given. */
export const SkillsLoadErrorAlert: React.FC<SkillsLoadErrorAlertProps> = ({
  hasRetryFailed = false,
  isRetryPending = false,
  onRetry,
  isLiveRegion,
  titleHeadingLevel,
  children,
}) => {
  const { t } = useTranslation();
  return (
    <Alert
      variant="danger"
      isInline
      isPlain
      isLiveRegion={isLiveRegion}
      component={titleHeadingLevel}
      title={
        hasRetryFailed
          ? t("agentic.plan.skillsStillLoadFailed")
          : t("agentic.plan.skillsLoadFailed")
      }
      actionLinks={
        onRetry != null ? (
          <AlertActionLink
            isAriaDisabled={isRetryPending}
            isLoading={isRetryPending}
            onClick={onRetry}
          >
            {t("agentic.plan.retrySkills")}
          </AlertActionLink>
        ) : undefined
      }
    >
      {children}
    </Alert>
  );
};

export interface PlanSkillsSectionProps {
  query: PlanSkillsQuery;
  /** Shown while the skills load. */
  loading: React.ReactNode;
  /**
   * Shown when the server cannot resolve a plan's skills (no resolve
   * endpoint, or `planSkillResolve` off): retrying cannot help.
   */
  unavailable: React.ReactNode;
  /** The error alert's body; `hasRetryFailed` once a retry failed too. */
  errorBody?: (hasRetryFailed: boolean) => React.ReactNode;
  /**
   * The resolved skills. Put `resultRef` on an element with
   * `tabIndex={-1}` that replaces the alert: it gets focus after a
   * successful retry.
   */
  children: (
    skills: SkillsByStage,
    resultRef: React.RefObject<HTMLDivElement>
  ) => React.ReactNode;
}

/**
 * The loading, error and unavailable states of a plan's skills (the plan
 * wizard Skills step, Skills by stage on a plan). A retry keeps the alert,
 * and the focused "Try again", in place until it settles and for at least
 * the retry's minimum progress time: unmounting it would drop focus to the
 * page body. On success focus moves to `resultRef`; a failed retry says
 * "still could not be loaded".
 */
export const PlanSkillsSection: React.FC<PlanSkillsSectionProps> = ({
  query,
  loading,
  unavailable,
  errorBody,
  children,
}) => {
  const state = capabilities.planSkillResolve
    ? planSkillsState(query)
    : "unavailable";
  const { retry, isPending, hasFailed, didSucceed, reset } =
    useRetryWithProgress(query.refetch);
  const resultRef = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (state === "ready" && !isPending) {
      if (didSucceed) {
        resultRef.current?.focus();
      }
      reset();
    }
  }, [state, isPending, didSucceed, reset]);

  if (state === "error" || isPending) {
    return (
      // Both plan surfaces hold it under an h2 (the wizard title, the
      // Skills by stage section).
      <SkillsLoadErrorAlert
        isLiveRegion
        titleHeadingLevel="h3"
        hasRetryFailed={hasFailed}
        isRetryPending={isPending}
        onRetry={retry}
      >
        {errorBody?.(hasFailed)}
      </SkillsLoadErrorAlert>
    );
  }
  if (state === "unavailable") {
    return <>{unavailable}</>;
  }
  const skills = query.skillsByStage;
  if (state === "loading" || skills == null) {
    return <>{loading}</>;
  }
  return <>{children(skills, resultRef)}</>;
};
