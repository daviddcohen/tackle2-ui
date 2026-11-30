import * as React from "react";
import { AxiosError } from "axios";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { Button, Content } from "@patternfly/react-core";

import { DevPaths } from "@app/Paths";
import {
  PartialStartError,
  StartApplicationMigrationsRequest,
  StartApplicationMigrationsResponse,
} from "@app/agentic";
import { Ref } from "@app/api/models";
import { NotificationsContext } from "@app/components/NotificationsContext";
import {
  BreadcrumbEntry,
  LinkTarget,
  breadcrumbTo,
} from "@app/hooks/useBreadcrumbs";
import { useLinkComponent } from "@app/hooks/useLinkComponent";
import { planRunPath } from "@app/pages/agentic/paths";
import { useStartApplicationMigrationsMutation } from "@app/queries/agentic";
import { getAxiosErrorMessage } from "@app/utils/utils";

/** A toast's link to the plan run (or runs) a start created. */
const StartedLink: React.FC<{ to: LinkTarget; label: string }> = ({
  to,
  label,
}) => (
  <Button variant="link" isInline component={useLinkComponent(to)}>
    {label}
  </Button>
);

/**
 * Starts migrations and shows what the server created: it opens the plan run
 * when one was created. When the applications resolved to several plans (one
 * run per plan), the page stays and a toast links to the plan runs.
 * When the server created none, a danger toast says so. When it started
 * some applications and refused others, a danger toast names each refused
 * one (from `applications`) with its reason, then each created plan run with
 * the applications it started and a link to it; the dialog stays open, like
 * on any other error.
 */
export const useStartMigrations = (
  linkCrumbs: BreadcrumbEntry[],
  onStarted?: (
    response: StartApplicationMigrationsResponse,
    request: StartApplicationMigrationsRequest
  ) => void,
  applications: Ref[] = []
) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { pushNotification } = React.useContext(NotificationsContext);
  const planRunTarget = (id: string) =>
    breadcrumbTo(planRunPath(id), "", linkCrumbs);
  const planRunsLink = (
    <StartedLink
      to={breadcrumbTo(DevPaths.planRuns, "", linkCrumbs)}
      label={t("agentic.execution.viewPlanRuns")}
    />
  );

  const showPartialStart = ({ created, notStarted }: PartialStartError) => {
    const nameOf = (id: number) =>
      applications.find((application) => application.id === id)?.name ??
      t("agentic.common.nameById", { id });
    pushNotification({
      title: t("agentic.execution.partialStartTitle", {
        count: notStarted.length,
      }),
      message: (
        <>
          {notStarted.map(({ applicationId, reason }) => (
            <Content component="p" key={applicationId}>
              {t("agentic.execution.notStartedReason", {
                application: nameOf(applicationId),
                reason,
              })}
            </Content>
          ))}
          {/* What did start: each plan run, with its applications. */}
          {created.map(({ planRunId, applicationIds }) => (
            <Content component="p" key={planRunId}>
              {t("agentic.execution.startedApplications", {
                applications: applicationIds.map(nameOf),
              })}{" "}
              <StartedLink
                to={planRunTarget(String(planRunId))}
                label={t("agentic.execution.viewPlanRun")}
              />
            </Content>
          ))}
        </>
      ),
      variant: "danger",
    });
  };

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
        const target = planRunTarget(planRuns[0].id);
        navigate(target.to, { state: target.state });
      } else {
        pushNotification({
          title: t("agentic.execution.planRunsStarted", {
            count: planRuns.length,
          }),
          message: planRunsLink,
          variant: "success",
        });
      }
    },
    (error: AxiosError) =>
      error instanceof PartialStartError
        ? showPartialStart(error)
        : pushNotification({
            title: getAxiosErrorMessage(error),
            variant: "danger",
          })
  );

  return { startMigrations: mutate, isStarting: isPending };
};
