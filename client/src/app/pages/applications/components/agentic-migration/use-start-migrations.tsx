import * as React from "react";
import { AxiosError } from "axios";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { Button } from "@patternfly/react-core";

import { DevPaths } from "@app/Paths";
import {
  PartialStartError,
  StartApplicationMigrationsRequest,
  StartApplicationMigrationsResponse,
} from "@app/agentic";
import { NotificationsContext } from "@app/components/NotificationsContext";
import { BreadcrumbEntry, breadcrumbTo } from "@app/hooks/useBreadcrumbs";
import { useLinkComponent } from "@app/hooks/useLinkComponent";
import { planRunPath } from "@app/pages/agentic/paths";
import { useStartApplicationMigrationsMutation } from "@app/queries/agentic";
import { getAxiosErrorMessage } from "@app/utils/utils";

/** A link to one plan run, with the page's trail, as a toast's action. */
const PlanRunLinkButton: React.FC<{
  planRunId: string;
  linkCrumbs: BreadcrumbEntry[];
  children: React.ReactNode;
}> = ({ planRunId, linkCrumbs, children }) => {
  const PlanRunLink = useLinkComponent(
    breadcrumbTo(planRunPath(planRunId), "", linkCrumbs)
  );
  return (
    <Button variant="link" isInline component={PlanRunLink}>
      {children}
    </Button>
  );
};

/**
 * Starts migrations and shows what the server created: it opens the plan run
 * when one was created. When the applications resolved to several plans (one
 * run per plan), the page stays and a toast links to the plan runs.
 * When the server created none, a danger toast says so. When it started
 * some applications and not others, the page stays (the preflight then
 * shows the started ones in progress) and a warning toast says which did
 * not start and why, with a link to what was created.
 */
export const useStartMigrations = (
  linkCrumbs: BreadcrumbEntry[],
  onStarted?: (
    response: StartApplicationMigrationsResponse,
    request: StartApplicationMigrationsRequest
  ) => void
) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { pushNotification } = React.useContext(NotificationsContext);
  const PlanRunsLink = useLinkComponent(
    breadcrumbTo(DevPaths.planRuns, "", linkCrumbs)
  );

  const { mutate, isPending } = useStartApplicationMigrationsMutation(
    (response, request) => {
      onStarted?.(response, request);
      const { planRuns } = response;
      if (planRuns.length === 0) {
        // The request succeeded but created nothing: say so, never "0 started".
        pushNotification({
          title: t("agentic.execution.noPlanRunStarted"),
          variant: "danger",
        });
      } else if (planRuns.length === 1) {
        const target = breadcrumbTo(
          planRunPath(planRuns[0].id),
          "",
          linkCrumbs
        );
        navigate(target.to, { state: target.state });
      } else {
        pushNotification({
          title: t("agentic.execution.planRunsStarted", {
            count: planRuns.length,
          }),
          message: (
            <Button variant="link" isInline component={PlanRunsLink}>
              {t("agentic.execution.viewPlanRuns")}
            </Button>
          ),
          variant: "success",
        });
      }
    },
    (error: AxiosError | PartialStartError) => {
      if (error instanceof PartialStartError) {
        // Some applications started: say which, and link what was created.
        const { created } = error;
        pushNotification({
          title: error.message,
          message:
            created.length === 1 ? (
              <PlanRunLinkButton
                planRunId={created[0].planRunId}
                linkCrumbs={linkCrumbs}
              >
                {t("agentic.execution.viewPlanRun")}
              </PlanRunLinkButton>
            ) : (
              <Button variant="link" isInline component={PlanRunsLink}>
                {t("agentic.execution.viewPlanRuns")}
              </Button>
            ),
          variant: "warning",
        });
        return;
      }
      pushNotification({
        title: getAxiosErrorMessage(error),
        variant: "danger",
      });
    }
  );

  return { startMigrations: mutate, isStarting: isPending };
};
