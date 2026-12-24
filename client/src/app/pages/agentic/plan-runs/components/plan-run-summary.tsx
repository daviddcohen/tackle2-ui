import * as React from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { Link, generatePath } from "react-router";
import textStyles from "@patternfly/react-styles/css/utilities/Text/text";

import { DevPaths } from "@app/Paths";
import { PlanRun, getCurrentStage, planRunDurationSeconds } from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { EmptyTextMessage } from "@app/components/EmptyTextMessage";
import { ExternalLink } from "@app/components/ExternalLink";
import { applicationDetailsPath } from "@app/pages/applications/paths";
import { formatTableDate, isWebUrl } from "@app/utils/utils";

import { RunModel } from "../../agents/components/agent-model";
import { DetailFacts } from "../../components/detail-section";
import { DurationValue } from "../../components/duration-value";
import { isNotStarted } from "../../components/plan-run-rows";
import { planRunStatusDetail } from "../../components/plan-runs-table";
import { planRunPath } from "../../paths";
import { TargetProfileLink } from "../../plans/components/target-profiles";

export const planRunStatusLineDetail = (t: TFunction, run: PlanRun) =>
  planRunStatusDetail(t, run, getCurrentStage(run));

export const planRunStarted = (t: TFunction, run: PlanRun) =>
  !isNotStarted(run) && run.startedAt != null
    ? t("agentic.planRun.startedAt", {
        started: formatTableDate(new Date(run.startedAt)),
      })
    : undefined;

/**
 * Undefined when a stage that ran does not report its commits: the fact then
 * reads "Unavailable".
 */
const commitCount = (run: PlanRun): React.ReactNode | undefined => {
  if (!capabilities.runResults) return undefined;
  const ran = run.stageRuns.filter((stageRun) => stageRun.status !== "Pending");
  if (ran.some((stageRun) => stageRun.commits == null)) return undefined;
  return String(
    ran.reduce((sum, stageRun) => sum + (stageRun.commits?.length ?? 0), 0)
  );
};

const runTargetProfile = (t: TFunction, run: PlanRun): React.ReactNode =>
  run.targetProfile == null ? (
    <EmptyTextMessage key="targetProfile" message={t("terms.none")} />
  ) : run.archetype != null ? (
    <TargetProfileLink
      key="targetProfile"
      archetype={run.archetype}
      targetProfile={run.targetProfile}
    />
  ) : (
    run.targetProfile.name
  );

/**
 * The Migration tab is on the application already, so it names the run
 * instead.
 */
export type PlanRunFactsContext = "run" | "application";

export const PlanRunFacts: React.FC<{
  run: PlanRun;
  context: PlanRunFactsContext;
  branchUrl?: string;
}> = ({ run, context, branchUrl }) => {
  const { t } = useTranslation();
  const isRunPage = context === "run";
  const isStarted = !isNotStarted(run);
  const facts: [string, React.ReactNode][] = [
    context === "application"
      ? [
          t("terms.name"),
          <Link key="name" to={planRunPath(run.name)}>
            {run.name}
          </Link>,
        ]
      : [
          t("terms.application"),
          run.application != null ? (
            <Link
              key="application"
              to={applicationDetailsPath(run.application.id)}
            >
              {run.application.name}
            </Link>
          ) : (
            <EmptyTextMessage key="application" message={t("terms.none")} />
          ),
        ],
    [
      t("agentic.entity.migrationPlan"),
      <Link
        key="plan"
        to={generatePath(DevPaths.migrationPlanDetails, {
          planId: String(run.plan.id),
        })}
      >
        {run.plan.name}
      </Link>,
    ],
    ...(capabilities.targetProfilePlans
      ? [
          [t("terms.targetProfile"), runTargetProfile(t, run)] satisfies [
            string,
            React.ReactNode,
          ],
        ]
      : []),
    ...(isRunPage && run.modelId != null
      ? [
          [
            t("terms.model"),
            <RunModel key="model" modelId={run.modelId} />,
          ] satisfies [string, React.ReactNode],
        ]
      : []),
    [
      t("terms.targetBranch"),
      !run.targetBranch ? (
        <EmptyTextMessage key="branch" message={t("terms.notAvailable")} />
      ) : branchUrl && isWebUrl(branchUrl) ? (
        <ExternalLink key="branch" href={branchUrl} isInline>
          <span className={textStyles.fontFamilyMonospace}>
            {run.targetBranch}
          </span>
        </ExternalLink>
      ) : (
        <span key="branch" className={textStyles.fontFamilyMonospace}>
          {run.targetBranch}
        </span>
      ),
    ],
    ...(isRunPage && isStarted
      ? [
          [
            t("terms.duration"),
            <DurationValue
              key="duration"
              seconds={planRunDurationSeconds(run)}
              phase={run.status}
            />,
          ] satisfies [string, React.ReactNode],
        ]
      : []),
    ...(isRunPage && isStarted && capabilities.runResults
      ? [
          [
            t("agentic.planRun.commits"),
            commitCount(run) ?? (
              <EmptyTextMessage
                key="commits"
                message={t("agentic.common.unavailable")}
              />
            ),
          ] satisfies [string, React.ReactNode],
        ]
      : []),
  ];
  return <DetailFacts facts={facts} isTwoColumn />;
};
