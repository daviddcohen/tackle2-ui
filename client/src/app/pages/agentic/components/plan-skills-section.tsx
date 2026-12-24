import * as React from "react";
import { useTranslation } from "react-i18next";

import { SkillsByStage } from "@app/agentic";
import { PlanSkillsQuery, planSkillsState } from "@app/queries/agentic";

import { LoadErrorAlert } from "./load-error-alert";
import { useRetryWithProgress } from "./use-retry-with-progress";

export interface PlanSkillsSectionProps {
  query: PlanSkillsQuery;
  /** Shown while the skills load. */
  loading: React.ReactNode;
  /** Shown when the answer lacks the skills by stage: a retry cannot help. */
  unavailable: React.ReactNode;
  /**
   * The error alert's title element: `h3` under the wizard's step title,
   * `h2` directly under a page's tabs.
   */
  errorTitleHeadingLevel?: "h2" | "h3";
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
 * The alert stays while a retry runs, because removing the focused "Try again"
 * would drop focus to the page body. After a success focus moves to
 * `resultRef`.
 */
export const PlanSkillsSection: React.FC<PlanSkillsSectionProps> = ({
  query,
  loading,
  unavailable,
  errorTitleHeadingLevel = "h3",
  errorBody,
  children,
}) => {
  const { t } = useTranslation();
  const state = planSkillsState(query);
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
      <LoadErrorAlert
        isLiveRegion
        title={t("agentic.plan.skillsLoadFailed")}
        retryFailedTitle={t("agentic.plan.skillsStillLoadFailed")}
        titleHeadingLevel={errorTitleHeadingLevel}
        hasRetryFailed={hasFailed}
        isRetryPending={isPending}
        onRetry={retry}
      >
        {errorBody?.(hasFailed)}
      </LoadErrorAlert>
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
