import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, generatePath, useParams } from "react-router";
import {
  Alert,
  EmptyState,
  PageSection,
  Truncate,
} from "@patternfly/react-core";
import textStyles from "@patternfly/react-styles/css/utilities/Text/text";

import { DevPaths } from "@app/Paths";
import { isTerminalRunPhase, testRunAgentRun } from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { failureReasonText } from "@app/agentic/run-outcome";
import { useHasSomeScopes } from "@app/auth";
import { EmptyTextMessage } from "@app/components/EmptyTextMessage";
import { PageHeader } from "@app/components/PageHeader";
import { AgenticFetchAlert } from "@app/components/agentic-fetch-error";
import {
  EntityDetailLoading,
  EntityDetailUnavailable,
} from "@app/components/entity-detail/entity-detail";
import { useAcpSession, useFetchAgentTestRuns } from "@app/queries/agentic";
import { agenticAcpScopes } from "@app/scopes";
import { formatTableDate } from "@app/utils/utils";

import { FullHeightView } from "../../components/agent-run/full-height-view";
import { runPushFact } from "../../components/agent-run/run-push-fact";
import { runVerificationFact } from "../../components/agent-run/run-verification-fact";
import { AgentRunTranscript } from "../../components/agent-run/transcript/agent-run-transcript";
import {
  DetailFacts,
  DetailFactsProps,
  LinkLabels,
} from "../../components/detail-section";
import { useGitWriteAccessHint } from "../../components/git-write-access-hint";
import {
  RunPageBody,
  RunStatusLine,
} from "../../plan-runs/components/run-page-layout";
import { RunModel } from "../components/agent-model";

/**
 * One agent test run and what the agent did: the recorded transcript, or
 * without `agentRunTranscript` the live session from when the page opened.
 */
const TestRunDetail: React.FC = () => {
  const { t } = useTranslation();
  const { agentId = "", runId = "" } = useParams<"agentId" | "runId">();
  const {
    agentTestRuns,
    isLoading,
    isFetching,
    isFetchedAfterMount,
    fetchError,
    refetch,
  } = useFetchAgentTestRuns(agentId);
  const run = agentTestRuns.find((candidate) => candidate.id === runId);
  // The cached list can be older than the run (opened from the toast): a run
  // that is not in it waits for the read made on opening the page.
  const isOpeningFetch = isFetching && !isFetchedAfterMount;

  const canAttach = useHasSomeScopes(agenticAcpScopes);
  const agentRun = run != null ? testRunAgentRun(run) : undefined;
  const isLive =
    !capabilities.agentRunTranscript &&
    canAttach &&
    run?.phase === "Running" &&
    run.acpReady === true;
  const { transcript, isAttached } = useAcpSession(agentRun?.name, { isLive });
  // Once shown, the live transcript stays when the run ends, so it does not
  // go away under a reader.
  const [liveShownFor, setLiveShownFor] = React.useState<string>();
  const isRunLive =
    !capabilities.agentRunTranscript &&
    canAttach &&
    run != null &&
    !isTerminalRunPhase(run.phase);
  if (isRunLive && liveShownFor !== runId) setLiveShownFor(runId);
  const isTranscriptShown =
    capabilities.agentRunTranscript ||
    isRunLive ||
    liveShownFor === runId ||
    transcript.length > 0;

  const credentialHint = useGitWriteAccessHint([run?.failureReason]);

  const agentRunsPath = `${generatePath(DevPaths.agentDetails, { agentId })}?tab=runs`;
  const breadcrumbs = [
    { title: t("sidebar.agents"), path: DevPaths.agents },
    {
      title: run?.agent.name ?? t("terms.agent"),
      path: agentRunsPath,
    },
    { title: run?.id ?? t("agentic.testRun.title") },
  ];

  if (run == null || agentRun == null) {
    if (isLoading || isOpeningFetch) {
      return <EntityDetailLoading breadcrumbs={breadcrumbs} />;
    }
    return (
      <EntityDetailUnavailable
        breadcrumbs={breadcrumbs}
        isNotFound={fetchError == null}
        notFoundTitle={t("agentic.testRun.notFoundTitle")}
        notFoundBody={t("agentic.testRun.notFoundBody")}
        backLabel={t("agentic.testRun.backToTestRuns")}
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
          to={generatePath(DevPaths.applicationDetails, {
            applicationId: String(run.application.id),
          })}
        >
          {run.application.name}
        </Link>
      ) : (
        <EmptyTextMessage message={t("agentic.common.unavailable")} />
      ),
    ],
    [t("terms.task"), run.task],
    ...(run.modelId != null
      ? [
          [
            t("terms.model"),
            <RunModel key="model" modelId={run.modelId} />,
          ] as [string, React.ReactNode],
        ]
      : []),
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
                  to: generatePath(DevPaths.skillDetails, {
                    skillId: skill.id,
                  }),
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
    ...(run.push != null ? [runPushFact(t, run.push)] : []),
  ];

  return (
    <>
      <PageSection hasBodyWrapper={false}>
        <PageHeader
          title={t("agentic.testRun.detailTitle", { name: run.id })}
          breadcrumbs={breadcrumbs}
          description={
            <RunStatusLine status={run.phase}>
              {isStarted && run.startedAt != null ? (
                t("agentic.planRun.startedAt", {
                  started: formatTableDate(new Date(run.startedAt)),
                })
              ) : run.waitingReason != null ? (
                <Truncate
                  content={t("agentic.common.waitingToStartReason", {
                    reason: run.waitingReason,
                  })}
                />
              ) : undefined}
            </RunStatusLine>
          }
        />
      </PageSection>

      <RunPageBody>
        {fetchError != null && (
          <AgenticFetchAlert
            title={t("agentic.fetchError.staleTitle")}
            error={fetchError}
            onRetry={() => void refetch()}
          />
        )}
        {run.phase === "Failed" && run.failureReason != null && (
          <Alert
            variant="danger"
            isInline
            isLiveRegion
            component="h2"
            title={t("agentic.testRun.failedTitle")}
          >
            {failureReasonText(
              run.failureReason,
              t("agentic.common.turnCancelled")
            )}
            {credentialHint}
          </Alert>
        )}
        <DetailFacts facts={facts} />
      </RunPageBody>

      {isTranscriptShown && (
        <PageSection hasBodyWrapper={false} isFilled>
          {isStarted ? (
            <FullHeightView>
              <AgentRunTranscript
                agentRun={agentRun}
                agentName={run.agent.name}
                phase={run.phase}
                liveEntries={transcript}
                isLiveAttached={isAttached}
                scrollsWithPageOnPhone
              />
            </FullHeightView>
          ) : (
            <EmptyState
              variant="xs"
              headingLevel="h2"
              titleText={t("agentic.testRun.transcriptNotStarted")}
            />
          )}
        </PageSection>
      )}
    </>
  );
};

export default TestRunDetail;
