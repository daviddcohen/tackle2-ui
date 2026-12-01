import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, generatePath, useParams } from "react-router-dom";
import {
  Alert,
  EmptyState,
  EmptyStateBody,
  PageSection,
} from "@patternfly/react-core";
import textStyles from "@patternfly/react-styles/css/utilities/Text/text";

import { DevPaths } from "@app/Paths";
import { testRunAgentRun } from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { EmptyTextMessage } from "@app/components/EmptyTextMessage";
import { PageHeader } from "@app/components/PageHeader";
import { AgenticFetchAlert } from "@app/components/agentic-fetch-error";
import {
  EntityDetailLoading,
  EntityDetailUnavailable,
} from "@app/components/entity-detail/entity-detail";
import { breadcrumbTo, useBreadcrumbs } from "@app/hooks/useBreadcrumbs";
import { useFetchAgentTestRuns } from "@app/queries/agentic";
import { formatDate } from "@app/utils/utils";

import { FullHeightView } from "../../components/agent-run/full-height-view";
import { runVerificationFact } from "../../components/agent-run/run-verification-fact";
import { AgentRunTranscript } from "../../components/agent-run/transcript/agent-run-transcript";
import {
  DetailFacts,
  DetailFactsProps,
  LinkLabels,
} from "../../components/detail-section";
import {
  RunPageBody,
  RunStatusLine,
} from "../../plan-runs/components/run-page-layout";

/**
 * One agent test run, read only, in one view: its status, why it failed
 * (when it did and says why), what it ran on, the branch it pushes to and,
 * once it ended, the verdict on the tree it pushed, then what the agent did. A test run is an AgentRun named by its id, so the
 * transcript reads it as the stage run page reads a stage's, at the full
 * height of the page. Without a transcript source on the server
 * (`agentRunTranscript`) the page ends with the facts; without added skills
 * (`agentTestRunAddedSkills`) that fact is left out.
 */
const TestRunDetail: React.FC = () => {
  const { t } = useTranslation();
  const { agentId = "", runId = "" } = useParams<"agentId" | "runId">();
  const { agentTestRuns, isLoading, isFetching, fetchError, refetch } =
    useFetchAgentTestRuns(agentId);
  const run = agentTestRuns.find((candidate) => candidate.id === runId);
  // The cached list can predate a new run (opened from the queued toast while
  // the list refetches): a missing run waits for the fetch made on opening the
  // page. Later polls do not bring the spinner back. The run whose opening
  // fetch settled is set while rendering, so no effect renders the page twice.
  const [settledRunId, setSettledRunId] = React.useState<string>();
  if (!isFetching && settledRunId !== runId) setSettledRunId(runId);
  const isOpeningFetch = isFetching && settledRunId !== runId;

  // The agent's Runs tab lists its test runs.
  const agentRunsPath = `${generatePath(DevPaths.agentDetails, { agentId })}?tab=runs`;
  const { breadcrumbs, linkCrumbs } = useBreadcrumbs(
    run?.name ?? t("agentic.testRun.title"),
    [
      { title: t("sidebar.agents"), path: DevPaths.agents },
      // While the run loads or is missing, the agent is not named.
      ...(run != null ? [{ title: run.agent.name, path: agentRunsPath }] : []),
    ]
  );

  if (run == null) {
    if (isLoading || isOpeningFetch) {
      return <EntityDetailLoading breadcrumbs={breadcrumbs} />;
    }
    return (
      <EntityDetailUnavailable
        breadcrumbs={breadcrumbs}
        isNotFound={fetchError == null}
        notFoundTitle={t("agentic.testRun.notFoundTitle")}
        notFoundBody={t("agentic.testRun.notFoundBody")}
        backLabel={t("agentic.testRun.goToTestRuns")}
        backPath={agentRunsPath}
        error={fetchError}
        onRetry={() => void refetch()}
      />
    );
  }

  const isStarted = run.phase !== "Pending";
  const addedSkills = run.addedSkills ?? [];
  const facts: DetailFactsProps["facts"] = [
    [
      t("terms.application"),
      run.application != null ? (
        <Link
          {...breadcrumbTo(
            generatePath(DevPaths.applicationDetails, {
              applicationId: String(run.application.id),
            }),
            "",
            linkCrumbs
          )}
        >
          {run.application.name}
        </Link>
      ) : (
        <EmptyTextMessage message={t("agentic.common.unavailable")} />
      ),
    ],
    [t("terms.task"), run.task],
    ...(run.targetBranch != null
      ? [
          [
            t("terms.targetBranch"),
            <span key="branch" className={textStyles.fontFamilyMonospace}>
              {run.targetBranch}
            </span>,
          ] as [string, React.ReactNode],
        ]
      : []),
    ...(capabilities.agentTestRunAddedSkills
      ? [
          [
            t("agentic.agentDetail.addedSkills"),
            addedSkills.length > 0 ? (
              <LinkLabels
                key="added"
                items={addedSkills.map((skill) => ({
                  id: skill.id,
                  name: skill.name,
                  to: breadcrumbTo(
                    generatePath(DevPaths.skillDetails, { skillId: skill.id }),
                    "",
                    linkCrumbs
                  ),
                }))}
              />
            ) : (
              <EmptyTextMessage key="added" message={t("terms.none")} />
            ),
          ] as [string, React.ReactNode],
        ]
      : []),
    ...(run.verification != null
      ? [runVerificationFact(t, run.verification)]
      : []),
  ];

  return (
    <>
      <PageSection hasBodyWrapper={false}>
        <PageHeader
          title={run.name}
          breadcrumbs={breadcrumbs}
          description={
            <RunStatusLine status={run.phase}>
              {isStarted && run.startedAt != null
                ? t("agentic.planRun.startedAt", {
                    started: formatDate(new Date(run.startedAt)),
                  })
                : run.waitingReason != null
                  ? t("agentic.common.waitingToStartReason", {
                      reason: run.waitingReason,
                    })
                  : undefined}
            </RunStatusLine>
          }
        />
      </PageSection>

      <RunPageBody>
        {/* A failed refresh keeps the run read before, under the alert. */}
        {fetchError != null && (
          <AgenticFetchAlert
            title={t("agentic.fetchError.staleTitle")}
            error={fetchError}
            onRetry={() => void refetch()}
          />
        )}
        {/* Why it failed, above the facts, as the stage page says it. */}
        {run.phase === "Failed" && run.failureReason != null && (
          <Alert
            variant="danger"
            isInline
            isLiveRegion
            component="h2"
            title={t("agentic.testRun.failedTitle")}
          >
            {run.failureReason}
          </Alert>
        )}
        <DetailFacts facts={facts} />
      </RunPageBody>

      {capabilities.agentRunTranscript && (
        <PageSection hasBodyWrapper={false} isFilled>
          {isStarted ? (
            <FullHeightView>
              <AgentRunTranscript
                agentRun={testRunAgentRun(run)}
                agentName={run.agent.name}
                phase={run.phase}
              />
            </FullHeightView>
          ) : (
            <EmptyState variant="xs">
              <EmptyStateBody>
                {t("agentic.testRun.transcriptNotStarted")}
              </EmptyStateBody>
            </EmptyState>
          )}
        </PageSection>
      )}
    </>
  );
};

export default TestRunDetail;
