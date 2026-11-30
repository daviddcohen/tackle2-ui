import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import textStyles from "@patternfly/react-styles/css/utilities/Text/text";

import { ApplicationMigrationView, EntityRef, PlanRun } from "@app/agentic";
import { EmptyTextMessage } from "@app/components/EmptyTextMessage";
import { ExternalLink } from "@app/components/ExternalLink";
import { LinkTarget } from "@app/hooks/useBreadcrumbs";
import {
  DetailFacts,
  DetailSection,
} from "@app/pages/agentic/components/detail-section";
import { linkToPath } from "@app/pages/agentic/components/skill-origin";
import { planRunPath } from "@app/pages/agentic/paths";
import { targetProfilePath } from "@app/pages/archetypes/paths";
import { formatTableDate } from "@app/utils/utils";

import { Fact, LinkTo } from "./types";

/** The Latest plan run heading: it takes focus once a decision is sent. */
export const LATEST_PLAN_RUN_HEADING_ID = "latest-plan-run-heading";

/**
 * Latest plan run: the application's latest run (its name, the target
 * profile this application ran on when the run reports it, the target
 * branch and the start), then its stages. With several runs, a sentence
 * says so and links to the Plan runs tab. Before a run, only the content
 * (the empty sentence).
 */
export const LatestPlanRun: React.FC<{
  migration: ApplicationMigrationView;
  planRun?: PlanRun;
  applicationId: number;
  /** The plan runs that include the application. */
  runCount: number;
  planRunsTabTo: LinkTarget;
  linkTo: LinkTo;
  /** Which plan the run ran, when it is not the application's. */
  description?: React.ReactNode;
  children: React.ReactNode;
}> = ({
  migration,
  planRun,
  applicationId,
  runCount,
  planRunsTabTo,
  linkTo,
  description,
  children,
}) => {
  const { t } = useTranslation();
  const runRef = migration.planRun;
  const severalRuns =
    runRef != null && runCount > 1 ? (
      <>
        {t("agentic.execution.latestOfPlanRuns", { count: runCount })}{" "}
        <Link {...planRunsTabTo}>{t("agentic.execution.viewPlanRuns")}</Link>
      </>
    ) : null;
  return (
    <DetailSection
      headingId={LATEST_PLAN_RUN_HEADING_ID}
      title={t("agentic.execution.latestPlanRun")}
      description={
        description != null && severalRuns != null ? (
          <>
            {description} {severalRuns}
          </>
        ) : (
          (description ?? severalRuns ?? undefined)
        )
      }
    >
      {runRef != null && (
        <LatestRunFacts
          runRef={runRef}
          migration={migration}
          planRun={planRun}
          applicationId={applicationId}
          linkTo={linkTo}
        />
      )}
      {children}
    </DetailSection>
  );
};

/**
 * The latest run's facts: Plan run, the target profile this application
 * ran on (when the run reports it), Target branch and Started.
 */
const LatestRunFacts: React.FC<{
  runRef: EntityRef;
  migration: ApplicationMigrationView;
  planRun?: PlanRun;
  applicationId: number;
  linkTo: LinkTo;
}> = ({ runRef, migration, planRun, applicationId, linkTo }) => {
  const { t } = useTranslation();
  // The tab waits for the run, so a value missing here means the run could
  // not be read: unknown.
  const unavailable = (
    <EmptyTextMessage message={t("agentic.common.unavailable")} />
  );
  const to = (path: string) => linkToPath(linkTo, path);
  const targetBranch = migration.result?.targetBranch ?? planRun?.targetBranch;
  // Absent when the run does not report it.
  const ranOn = planRun?.targetProfiles?.find(
    (entry) => entry.application.id === applicationId
  );
  const monospace = (value: string) => (
    <span className={textStyles.fontFamilyMonospace}>{value}</span>
  );
  const ranOnFacts: Fact[] =
    ranOn != null
      ? [
          [
            t("terms.targetProfile"),
            ranOn.targetProfile == null ? (
              <EmptyTextMessage key="ran-on" message={t("terms.none")} />
            ) : ranOn.archetype != null ? (
              <Link
                key="ran-on"
                {...to(
                  targetProfilePath(ranOn.archetype.id, ranOn.targetProfile.id)
                )}
              >
                {ranOn.targetProfile.name}
              </Link>
            ) : (
              ranOn.targetProfile.name
            ),
          ],
        ]
      : [];
  const facts: Fact[] = [
    [
      t("agentic.entity.planRun"),
      <Link key="run" {...linkTo(planRunPath(runRef.id))}>
        {runRef.name}
      </Link>,
    ],
    ...ranOnFacts,
    [
      t("terms.targetBranch"),
      targetBranch == null ? (
        unavailable
      ) : migration.result?.branchUrl ? (
        <ExternalLink key="branch" href={migration.result.branchUrl} isInline>
          {monospace(targetBranch)}
        </ExternalLink>
      ) : (
        monospace(targetBranch)
      ),
    ],
    [
      t("terms.started"),
      // A pending run's start is not a start, as in the plan runs list.
      planRun?.status === "Pending" ? (
        <EmptyTextMessage message={t("terms.notStarted")} />
      ) : planRun == null || !planRun.startedAt ? (
        unavailable
      ) : (
        formatTableDate(new Date(planRun.startedAt))
      ),
    ],
  ];
  return <DetailFacts facts={facts} isTwoColumn />;
};
