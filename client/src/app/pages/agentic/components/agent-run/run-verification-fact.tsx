import * as React from "react";
import { TFunction } from "i18next";
import { Button, Popover } from "@patternfly/react-core";
import { RhUiQuestionMarkCircleIcon } from "@patternfly/react-icons";

import { AgentRunVerification } from "@app/agentic";

import { RunVerificationStatus } from "../agentic-status";
import { DetailFactsProps } from "../detail-section";

/** The controller shortens commits to this length too. */
export const SHORT_COMMIT = 12;

/** The controller's verdict on the code that an agent run pushed. */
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
