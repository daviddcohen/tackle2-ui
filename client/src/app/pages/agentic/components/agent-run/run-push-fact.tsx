import { TFunction } from "i18next";

import { AgentRunPush } from "@app/agentic";

import { RunPushStatus } from "../agentic-status";
import { DetailFactsProps } from "../detail-section";

import { SHORT_COMMIT } from "./run-verification-fact";

/**
 * What an agent run pushed. A failed push shows only the branch, because the
 * page's alert already gives the reason.
 */
export const runPushFact = (
  t: TFunction,
  { status, reason, branch, base, commit, commits }: AgentRunPush
): DetailFactsProps["facts"][number] => {
  const to = commit?.slice(0, SHORT_COMMIT);
  const from = base?.slice(0, SHORT_COMMIT);
  const pushed =
    status === "pushed"
      ? [
          commits != null
            ? t("agentic.agentRun.push.commits", { count: commits })
            : undefined,
          to != null
            ? from != null
              ? t("agentic.agentRun.push.range", { from, to })
              : t("agentic.agentRun.push.tip", { commit: to })
            : undefined,
        ]
      : [];
  const detail = [...pushed, status !== "failed" ? reason : undefined]
    .filter(Boolean)
    .join(", ");
  return [
    t("agentic.agentRun.push.title"),
    <RunPushStatus
      key="push"
      status={status}
      supportingText={
        branch == null
          ? detail
          : detail
            ? t("agentic.agentRun.push.onBranchDetail", { branch, detail })
            : t("agentic.agentRun.push.onBranch", { branch })
      }
    />,
  ];
};
