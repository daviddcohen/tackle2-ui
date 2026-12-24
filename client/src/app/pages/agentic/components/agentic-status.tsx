import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, To } from "react-router";
import {
  Button,
  Content,
  Icon,
  Popover,
  Stack,
  StackItem,
  Tooltip,
} from "@patternfly/react-core";
import {
  BanIcon,
  CheckCircleIcon,
  ExclamationCircleIcon,
  ExclamationTriangleIcon,
  InProgressIcon,
  MinusCircleIcon,
  NotStartedIcon,
  PendingIcon,
  TimesCircleIcon,
  UnknownIcon,
} from "@patternfly/react-icons";
import textStyles from "@patternfly/react-styles/css/utilities/Text/text";

import {
  AgentRunPush,
  AgentRunVerificationResult,
  ApplicationMigrationDisplayStatus,
  RunStatus as RunStatusValue,
  VerificationStatus,
} from "@app/agentic";
import { IconWithLabel } from "@app/components/Icons/IconWithLabel";

/**
 * How a status shows: an icon beside its text. Without `status` the icon is
 * grey, for states that need no attention.
 */

export interface StatusPresentation {
  labelKey: string;
  status?: "info" | "success" | "warning" | "danger";
  icon: React.ComponentType;
}

const pending: StatusPresentation = {
  labelKey: "agentic.runStatus.pending",
  icon: PendingIcon,
};
const running: StatusPresentation = {
  labelKey: "agentic.runStatus.running",
  status: "info",
  icon: InProgressIcon,
};
const succeeded: StatusPresentation = {
  labelKey: "agentic.runStatus.succeeded",
  status: "success",
  icon: CheckCircleIcon,
};
const failed: StatusPresentation = {
  labelKey: "agentic.runStatus.failed",
  status: "danger",
  icon: ExclamationCircleIcon,
};
const actionRequired: StatusPresentation = {
  labelKey: "agentic.runStatus.awaitingApproval",
  status: "warning",
  icon: ExclamationTriangleIcon,
};
const canceled: StatusPresentation = {
  labelKey: "agentic.runStatus.canceled",
  status: "info",
  icon: TimesCircleIcon,
};

export const statusPresentation: {
  run: Record<RunStatusValue, StatusPresentation>;
  migration: Record<ApplicationMigrationDisplayStatus, StatusPresentation>;
  verification: Record<VerificationStatus, StatusPresentation>;
  runVerification: Record<AgentRunVerificationResult, StatusPresentation>;
  runPush: Record<AgentRunPush["status"], StatusPresentation>;
} = {
  run: {
    Pending: pending,
    Running: running,
    Succeeded: succeeded,
    Failed: failed,
    AwaitingApproval: actionRequired,
    Canceled: canceled,
  },
  migration: {
    notConfigured: {
      labelKey: "agentic.migrationStatus.notConfigured",
      icon: MinusCircleIcon,
    },
    preflightReady: {
      labelKey: "agentic.migrationStatus.preflightReady",
      icon: NotStartedIcon,
    },
    preflightBlocked: {
      labelKey: "agentic.migrationStatus.preflightBlocked",
      icon: BanIcon,
    },
    reviewRequired: {
      labelKey: "agentic.migrationStatus.reviewRequired",
      status: "warning",
      icon: ExclamationTriangleIcon,
    },
    pending,
    running,
    actionRequired,
    succeeded,
    failed,
    canceled,
  },
  verification: {
    verified: {
      labelKey: "agentic.verificationStatus.verified",
      status: "success",
      icon: CheckCircleIcon,
    },
    // Nothing was checked, so it stays neutral.
    notVerified: {
      labelKey: "agentic.verificationStatus.notVerified",
      icon: MinusCircleIcon,
    },
    pending: {
      labelKey: "agentic.verificationStatus.pending",
      icon: PendingIcon,
    },
    unreachable: {
      labelKey: "agentic.verificationStatus.unreachable",
      status: "danger",
      icon: ExclamationCircleIcon,
    },
  },
  // Only a measured pass is green.
  runVerification: {
    passed: {
      labelKey: "agentic.runVerification.passed",
      status: "success",
      icon: CheckCircleIcon,
    },
    failed: {
      labelKey: "agentic.runVerification.failed",
      status: "warning",
      icon: ExclamationTriangleIcon,
    },
    incomplete: {
      labelKey: "agentic.runVerification.incomplete",
      status: "warning",
      icon: ExclamationTriangleIcon,
    },
    notRun: {
      labelKey: "agentic.runVerification.notRun",
      icon: MinusCircleIcon,
    },
    notReported: {
      labelKey: "agentic.runVerification.notReported",
      icon: UnknownIcon,
    },
    unknown: {
      labelKey: "agentic.runVerification.unknown",
      icon: UnknownIcon,
    },
  },
  runPush: {
    pushed: {
      labelKey: "agentic.runPush.pushed",
      status: "success",
      icon: CheckCircleIcon,
    },
    noChanges: {
      labelKey: "agentic.runPush.noChanges",
      icon: MinusCircleIcon,
    },
    failed: {
      labelKey: "agentic.runPush.failed",
      status: "danger",
      icon: ExclamationCircleIcon,
    },
    unknown: {
      labelKey: "agentic.runPush.unknown",
      icon: UnknownIcon,
    },
  },
};

export interface AgenticStatusProps {
  to?: To;
  supportingText?: React.ReactNode;
  /** Opens from the status text: a tooltip on a link, a popover otherwise. */
  reason?: string;
}

export const StatusReason: React.FC<{
  term: string;
  reason: React.ReactNode;
}> = ({ term, reason }) => (
  <Popover aria-label={term} bodyContent={reason}>
    <Button variant="link" isInline>
      {term}
    </Button>
  </Popover>
);

const PresentedStatus: React.FC<
  AgenticStatusProps & {
    /** Undefined for a value that a newer server sends. */
    presentation: StatusPresentation | undefined;
    value: string;
  }
> = ({ presentation, value, to, supportingText, reason }) => {
  const { t } = useTranslation();
  const text = presentation == null ? value : t(presentation.labelKey);
  const StatusIcon = presentation?.icon ?? UnknownIcon;
  const hasReason = reason != null && reason.trim() !== "";
  let label: React.ReactNode = text;
  if (to != null) {
    const link = <Link to={to}>{text}</Link>;
    label = hasReason ? <Tooltip content={reason}>{link}</Tooltip> : link;
  } else if (hasReason) {
    label = <StatusReason term={text} reason={reason} />;
  }
  const iconed = (
    <IconWithLabel
      icon={
        <Icon status={presentation?.status}>
          <StatusIcon />
        </Icon>
      }
      label={label}
    />
  );
  if (supportingText == null || supportingText === "") return iconed;
  return (
    <Stack>
      <StackItem>{iconed}</StackItem>
      <StackItem>
        <Content component="small" className={textStyles.textColorSubtle}>
          {supportingText}
        </Content>
      </StackItem>
    </Stack>
  );
};

/**
 * A stage that never ran will not run once its run has ended, so "Pending"
 * would mislead.
 */
const notRun: StatusPresentation = {
  labelKey: "agentic.runStatus.notRun",
  icon: MinusCircleIcon,
};

export const runStatusPresentation = (
  status: RunStatusValue,
  runEnded = false
): StatusPresentation =>
  runEnded && status === "Pending" ? notRun : statusPresentation.run[status];

export const RunStatus: React.FC<
  AgenticStatusProps & { status: RunStatusValue; runEnded?: boolean }
> = ({ status, runEnded, ...props }) => (
  <PresentedStatus
    presentation={runStatusPresentation(status, runEnded)}
    value={status}
    {...props}
  />
);

export const MigrationStatus: React.FC<
  AgenticStatusProps & { status: ApplicationMigrationDisplayStatus }
> = ({ status, ...props }) => (
  <PresentedStatus
    presentation={statusPresentation.migration[status]}
    value={status}
    {...props}
  />
);

export const VerificationStatusText: React.FC<
  AgenticStatusProps & { status: VerificationStatus }
> = ({ status, ...props }) => (
  <PresentedStatus
    presentation={statusPresentation.verification[status]}
    value={status}
    {...props}
  />
);

export const RunVerificationStatus: React.FC<
  AgenticStatusProps & { result: AgentRunVerificationResult }
> = ({ result, ...props }) => (
  <PresentedStatus
    presentation={statusPresentation.runVerification[result]}
    value={result}
    {...props}
  />
);

export const RunPushStatus: React.FC<
  AgenticStatusProps & { status: AgentRunPush["status"] }
> = ({ status, ...props }) => (
  <PresentedStatus
    presentation={statusPresentation.runPush[status]}
    value={status}
    {...props}
  />
);
