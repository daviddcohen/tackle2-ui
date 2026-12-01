import * as React from "react";
import { TFunction } from "i18next";
import { Button, Popover } from "@patternfly/react-core";
import { RhUiQuestionMarkCircleIcon } from "@patternfly/react-icons";

import { AgentRunVerification } from "@app/agentic";

import { RunVerificationStatus } from "../agentic-status";
import { DetailFactsProps } from "../detail-section";

/** The length the controller abbreviates a commit to in its own message. */
const SHORT_COMMIT = 12;

/**
 * The Verification fact of an agent run that ended: the controller's
 * verdict on the tree the run pushed, with the harness's reason and the
 * commit it measured on a second line, and help on what was checked.
 */
export const runVerificationFact = (
  t: TFunction,
  { result, reason, commit }: AgentRunVerification
): DetailFactsProps["facts"][number] => {
  const shortCommit = commit?.slice(0, SHORT_COMMIT);
  return [
    t("agentic.agentRun.verification.title"),
    <RunVerificationStatus
      key="verification"
      result={result}
      supportingText={
        shortCommit != null
          ? reason != null
            ? t("agentic.agentRun.verification.reasonOnCommit", {
                reason,
                commit: shortCommit,
              })
            : t("agentic.agentRun.verification.onCommit", {
                commit: shortCommit,
              })
          : reason
      }
    />,
    {
      termHelp: (
        <Popover
          aria-label={t("agentic.agentRun.verification.title")}
          bodyContent={t("agentic.agentRun.verification.help")}
          closeBtnAriaLabel={t("actions.close")}
        >
          <Button
            variant="plain"
            hasNoPadding
            aria-label={t("agentic.agentRun.verification.helpLabel")}
            icon={<RhUiQuestionMarkCircleIcon />}
          />
        </Popover>
      ),
    },
  ];
};
