import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router";
import { Content } from "@patternfly/react-core";

import { DevPaths } from "@app/Paths";
import {
  EntityRef,
  NotStartedApplication,
  PartialStartError,
  StartPlanRunsRequest,
  StartPlanRunsResponse,
} from "@app/agentic";
import { reasonOf } from "@app/api/rest/agentic";
import { NotificationsContext } from "@app/components/NotificationsContext";
import { startedRunsState } from "@app/pages/agentic/plan-runs/plan-runs-paths";
import { agenticKeys, useStartPlanRunsMutation } from "@app/queries/agentic";

/** The applications a start did not start. */
export interface NotStartedResult {
  notStarted: NotStartedApplication[];
  /**
   * The start's id, when at least one run of this attempt started or may
   * have started (the Hub gave no answer for it).
   */
  startId?: string;
}

/**
 * Starts runs and moves to them, with a success toast. When some or all did not
 * start, `onNotStarted` gets them and the page stays. The caller starts one at
 * a time.
 *
 * When a run started or may have, the list of runs is read again first, so that
 * the runs page shows it, and the dialog does not start it twice.
 *
 * Leaving the page does not stop a start: a toast says how it ended.
 */
export const useStartMigrations = (
  /** Called once every run started, before the page moves to them. */
  onStarted?: () => void
) => {
  const { t } = useTranslation();
  const { pushNotification } = React.useContext(NotificationsContext);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [isStarting, setStarting] = React.useState(false);
  const [progress, setProgress] = React.useState<{
    done: number;
    total: number;
  }>();
  const isMountedRef = React.useRef(false);
  React.useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);
  const { mutateAsync } = useStartPlanRunsMutation();

  // The list of every run, which the dialog and the landing show; a read
  // already under way is joined. Exact: the key's empty filter also matches
  // the list of one plan or application, which is read when shown.
  const readRuns = (type: "inactive" | "all") =>
    queryClient
      .refetchQueries(
        { queryKey: agenticKeys.list("planRuns", {}), exact: true, type },
        { cancelRefetch: false }
      )
      .catch(() => undefined);

  const notStartedOf = (
    request: StartPlanRunsRequest,
    error: unknown
  ): NotStartedResult =>
    error instanceof PartialStartError
      ? {
          notStarted: error.notStarted,
          // A run the Hub did not answer for may exist, as one that started.
          startId:
            error.created.length > 0 ||
            error.notStarted.some(({ isOutcomeUnknown }) => isOutcomeUnknown)
              ? request.startId
              : undefined,
        }
      : {
          // Failed before any run: the answer is every one's reason.
          notStarted: request.runs.map(({ applicationId }) => ({
            applicationId,
            reason: reasonOf(error, t),
          })),
        };

  /** The toast of a start whose runs all started. */
  const startedToast = (
    request: StartPlanRunsRequest,
    response: StartPlanRunsResponse,
    plans: readonly EntityRef[]
  ) => {
    // This attempt's plans: a retry posts only what had not started.
    const planIds = new Set(request.runs.map(({ planId }) => planId));
    const [plan] = [...planIds];
    return planIds.size === 1
      ? t("agentic.execution.startDialog.startedToast", {
          count: response.planRuns.length,
          plan: plans.find(({ id }) => id === plan)?.name ?? plan,
        })
      : t("agentic.execution.startDialog.startedToastPlans", {
          count: response.planRuns.length,
          plans: planIds.size,
        });
  };

  const startedRunsLink = (
    <Link to={DevPaths.planRuns} state={startedRunsState}>
      {t("agentic.execution.startDialog.viewStartedRuns")}
    </Link>
  );

  const start = async (
    request: StartPlanRunsRequest,
    onNotStarted: (result: NotStartedResult) => void,
    plans: readonly EntityRef[]
  ) => {
    setProgress({ done: 0, total: request.runs.length });
    let response: StartPlanRunsResponse | undefined;
    let failure: unknown;
    try {
      response = await mutateAsync({
        request,
        onProgress: (done, total) => setProgress({ done, total }),
      });
    } catch (error) {
      failure = error;
    }
    if (response != null) {
      // The start waited for the lists on screen, the dialog's included. When
      // the user left the page under the dialog meanwhile, that list may be
      // off screen, and the toast's link would open it from before the start.
      await readRuns("inactive");
      pushNotification({
        title: startedToast(request, response, plans),
        variant: "success",
        message: isMountedRef.current ? undefined : startedRunsLink,
      });
      if (!isMountedRef.current) return;
      onStarted?.();
      navigate(DevPaths.planRuns, {
        state: startedRunsState,
      });
      return;
    }
    const result = notStartedOf(request, failure);
    // A start that failed did not wait for the lists it refreshes.
    if (result.startId != null) await readRuns("all");
    if (isMountedRef.current) {
      onNotStarted(result);
      return;
    }
    // One reason fits: a run that may exist comes first, so the user looks
    // before starting it again.
    const { reason } =
      result.notStarted.find(({ isOutcomeUnknown }) => isOutcomeUnknown) ??
      result.notStarted[0];
    pushNotification({
      title: t("agentic.execution.partialStartTitle", {
        count: result.notStarted.length,
      }),
      variant: "danger",
      message: (
        <>
          <Content component="p">{reason}</Content>
          {result.startId != null && startedRunsLink}
        </>
      ),
    });
  };

  return {
    startMigrations: (
      request: StartPlanRunsRequest,
      onNotStarted: (result: NotStartedResult) => void,
      /** For the toast to name the plan of the runs. */
      plans: readonly EntityRef[]
    ) => {
      setStarting(true);
      void start(request, onNotStarted, plans).finally(() => {
        setStarting(false);
        setProgress(undefined);
      });
    },
    isStarting,
    /** While a start is going: the applications settled, of its total. */
    progress,
  };
};

export type OnStartRuns = ReturnType<
  typeof useStartMigrations
>["startMigrations"];
