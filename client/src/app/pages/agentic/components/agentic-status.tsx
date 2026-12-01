import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { Content, Icon, Stack, StackItem } from "@patternfly/react-core";
import {
  BanIcon,
  CheckCircleIcon,
  ExclamationCircleIcon,
  ExclamationTriangleIcon,
  InProgressIcon,
  MinusCircleIcon,
  NotStartedIcon,
  PendingIcon,
  UnknownIcon,
} from "@patternfly/react-icons";
import textStyles from "@patternfly/react-styles/css/utilities/Text/text";

import {
  AgentRunVerificationResult,
  ApplicationMigrationDisplayStatus,
  ApplicationPreflightStatus,
  ConfigurationCheck,
  ConfigurationCheckStatus,
  RunStatus as RunStatusValue,
  VerificationStatus,
} from "@app/agentic";
import { IconWithLabel } from "@app/components/Icons/IconWithLabel";
import { LinkTarget } from "@app/hooks/useBreadcrumbs";

/**
 * The one presentation of agentic statuses: an icon beside the text, laid out
 * as `IconedStatus` does it, never a colored `Label`. `status` is the PF
 * `Icon` status; without one the icon stays grey, which is how every state
 * that needs no attention reads (Pending, Ready to start, Blocked, Not
 * configured, Not evaluated). Danger is reserved for failures.
 */

export interface StatusPresentation {
  /** i18n key of the label; filters and counts read it too, so all say the same. */
  labelKey: string;
  status?: "info" | "success" | "warning" | "danger";
  icon: React.ComponentType;
}

/** Aggregate of a plan's configuration checks. */
export type ConfigurationAggregate = "checksPassed" | "issues" | "notEvaluated";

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

export const statusPresentation: {
  run: Record<RunStatusValue, StatusPresentation>;
  migration: Record<ApplicationMigrationDisplayStatus, StatusPresentation>;
  verification: Record<VerificationStatus, StatusPresentation>;
  runVerification: Record<AgentRunVerificationResult, StatusPresentation>;
  configuration: Record<
    ConfigurationCheckStatus | ConfigurationAggregate,
    StatusPresentation
  >;
} = {
  // Run and stage. "Action required" is the only name for "a human must act".
  run: {
    Pending: pending,
    Running: running,
    Succeeded: succeeded,
    Failed: failed,
    AwaitingApproval: actionRequired,
  },
  // Application migration.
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
  },
  // Verification (models and model providers).
  verification: {
    verified: {
      labelKey: "agentic.verificationStatus.verified",
      status: "success",
      icon: CheckCircleIcon,
    },
    // Usable, but nothing was checked: neutral, like Not evaluated.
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
  // The verdict on the tree an agent run pushed. Only a measured pass reads
  // green; a check that did not pass or finish asks for attention, and the
  // rest claim nothing.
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
  // Configuration checks, one check and the aggregate.
  configuration: {
    passed: {
      labelKey: "agentic.configurationStatus.passed",
      status: "success",
      icon: CheckCircleIcon,
    },
    issue: {
      labelKey: "agentic.configurationStatus.issue",
      status: "warning",
      icon: ExclamationTriangleIcon,
    },
    notEvaluated: {
      labelKey: "agentic.configurationStatus.notEvaluated",
      icon: MinusCircleIcon,
    },
    checksPassed: {
      labelKey: "agentic.configurationStatus.checksPassed",
      status: "success",
      icon: CheckCircleIcon,
    },
    issues: {
      labelKey: "agentic.configurationStatus.issues",
      status: "warning",
      icon: ExclamationTriangleIcon,
    },
  },
};

/** Preflight outcome of one application, as its migration status. */
export const preflightDisplayStatus: Record<
  ApplicationPreflightStatus,
  ApplicationMigrationDisplayStatus
> = {
  ready: "preflightReady",
  blocked: "preflightBlocked",
  reviewRequired: "reviewRequired",
};

/**
 * Any check with an issue gives "{n} issues"; otherwise any check not
 * evaluated gives "Not evaluated"; only when every check passed, "Checks
 * passed".
 */
export const getConfigurationAggregate = (
  checks: ConfigurationCheck[]
): ConfigurationAggregate => {
  if (checks.some((check) => check.status === "issue")) return "issues";
  if (checks.some((check) => check.status === "notEvaluated")) {
    return "notEvaluated";
  }
  return "checksPassed";
};

export interface AgenticStatusProps {
  /**
   * Makes the status text a router `Link` to this target, when the status
   * navigates (the inventory Migration column). The words stay the
   * status label: a check name is its own cell, never the status text.
   */
  to?: LinkTarget;
  /** Subtle small second line under the status, for example a reason. No separators. */
  supportingText?: React.ReactNode;
}

const PresentedStatus: React.FC<
  AgenticStatusProps & {
    /** Undefined only for a value outside the domain union (a newer server). */
    presentation: StatusPresentation | undefined;
    value: string;
    count?: number;
  }
> = ({ presentation, value, count, to, supportingText }) => {
  const { t } = useTranslation();
  // An unknown value reads as itself with the unknown icon.
  const text =
    presentation == null
      ? value
      : t(presentation.labelKey, count != null ? { count } : undefined);
  const StatusIcon = presentation?.icon ?? UnknownIcon;
  // The label is never truncated: status cells are sized for the text.
  const iconed = (
    <IconWithLabel
      icon={
        <Icon status={presentation?.status}>
          <StatusIcon />
        </Icon>
      }
      label={to != null ? <Link {...to}>{text}</Link> : text}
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
 * A stage that never ran in a run that has ended: nothing will start it,
 * so it reads "Not run" rather than Pending.
 */
const notRun: StatusPresentation = {
  labelKey: "agentic.runStatus.notRun",
  icon: MinusCircleIcon,
};

/** A run or stage status; `runEnded` for a stage of a run that has ended. */
export const runStatusPresentation = (
  status: RunStatusValue,
  runEnded = false
): StatusPresentation =>
  runEnded && status === "Pending" ? notRun : statusPresentation.run[status];

/**
 * Run, stage and agent test run status. With `runEnded` (a stage of a run
 * that has ended), a Pending stage reads "Not run".
 */
export const RunStatus: React.FC<
  AgenticStatusProps & { status: RunStatusValue; runEnded?: boolean }
> = ({ status, runEnded, ...props }) => (
  <PresentedStatus
    presentation={runStatusPresentation(status, runEnded)}
    value={status}
    {...props}
  />
);

/**
 * Application migration status. Blocked and Review before start take
 * the server's reason as `supportingText` when the caller has one.
 */
export const MigrationStatus: React.FC<
  AgenticStatusProps & { status: ApplicationMigrationDisplayStatus }
> = ({ status, ...props }) => (
  <PresentedStatus
    presentation={statusPresentation.migration[status]}
    value={status}
    {...props}
  />
);

/** Model and model provider verification; `statusReason` goes in `supportingText`. */
export const VerificationStatusText: React.FC<
  AgenticStatusProps & { status: VerificationStatus }
> = ({ status, ...props }) => (
  <PresentedStatus
    presentation={statusPresentation.verification[status]}
    value={status}
    {...props}
  />
);

/** The verdict on the tree an agent run pushed; its reason goes in `supportingText`. */
export const RunVerificationStatus: React.FC<
  AgenticStatusProps & { result: AgentRunVerificationResult }
> = ({ result, ...props }) => (
  <PresentedStatus
    presentation={statusPresentation.runVerification[result]}
    value={result}
    {...props}
  />
);

/** One configuration check (`status`) or the aggregate of a plan's checks (`checks`). */
export const ConfigurationStatus: React.FC<
  AgenticStatusProps &
    (
      | { status: ConfigurationCheckStatus; checks?: never }
      | { checks: ConfigurationCheck[]; status?: never }
    )
> = ({ status, checks, ...props }) => {
  if (checks == null) {
    return (
      <PresentedStatus
        presentation={statusPresentation.configuration[status]}
        value={status}
        {...props}
      />
    );
  }
  const aggregate = getConfigurationAggregate(checks);
  return (
    <PresentedStatus
      presentation={statusPresentation.configuration[aggregate]}
      value={aggregate}
      count={
        aggregate === "issues"
          ? checks.filter((check) => check.status === "issue").length
          : undefined
      }
      {...props}
    />
  );
};
