import * as React from "react";
import { useTranslation } from "react-i18next";
import {
  Button,
  EmptyState,
  EmptyStateActions,
  EmptyStateFooter,
  EmptyStateVariant,
  Tooltip,
} from "@patternfly/react-core";

import {
  ApplicationMigrationView,
  RunnableApplication,
  runStartCheck,
} from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { useFetchApplicationMigrations } from "@app/queries/agentic";
import { useFetchApplicationById } from "@app/queries/applications";
import { useFetchIdentities } from "@app/queries/identities";
import { isNotFoundError } from "@app/queries/retry";

/**
 * Returns why an application cannot run a migration plan, by the rule and in
 * the words of the Run migration plan dialog. Unread identities (`enabled`
 * false, or no access to credentials) count as unknown, not as missing.
 */
export const useRunOfferBlockedReason = (enabled = true) => {
  const { t } = useTranslation();
  const { identities, isSuccess } = useFetchIdentities(false, enabled);
  return (
    application: RunnableApplication,
    migration: ApplicationMigrationView | undefined
  ): string | undefined => {
    const check = runStartCheck(
      application,
      isSuccess ? identities : undefined,
      migration
    );
    if (check?.kind !== "blocked") return undefined;
    if ("blocker" in check) {
      return t(`agentic.execution.startDialog.reason.${check.blocker.kind}`);
    }
    return (
      check.reason?.trim() || t("agentic.migrationStatus.preflightBlocked")
    );
  };
};

/**
 * Why Run again is off on a run's page. Undefined while it can run, and while
 * the application is loading or cannot be read.
 */
export const useRunAgainBlockedReason = (
  applicationId: number | undefined,
  enabled: boolean
) => {
  const { t } = useTranslation();
  const isEnabled = enabled && applicationId != null;
  // Read once: Run again does not wait on a poll.
  const { application, fetchError } = useFetchApplicationById(
    isEnabled ? applicationId : undefined,
    false
  );
  const { migrations } = useFetchApplicationMigrations(
    isEnabled && capabilities.applicationMigrations && applicationId != null
      ? [applicationId]
      : []
  );
  const runOfferBlockedReason = useRunOfferBlockedReason(isEnabled);
  if (!enabled) return undefined;
  if (applicationId == null || isNotFoundError(fetchError)) {
    return t("message.applicationNotFound");
  }
  return application != null
    ? runOfferBlockedReason(application, migrations[applicationId])
    : undefined;
};

const RunMigrationPlanButton: React.FC<{
  blockedReason?: string;
  onClick: () => void;
}> = ({ blockedReason, onClick }) => {
  const { t } = useTranslation();
  const label = t("agentic.execution.startMigration");
  return blockedReason != null ? (
    <Tooltip content={blockedReason}>
      <Button variant="primary" isAriaDisabled>
        {label}
      </Button>
    </Tooltip>
  ) : (
    <Button variant="primary" onClick={onClick}>
      {label}
    </Button>
  );
};

export const NoPlanRunsEmptyState: React.FC<{
  /** Undefined for a user who cannot run plans. */
  onRun?: () => void;
  blockedReason?: string;
  headingLevel: "h2" | "h3";
}> = ({ onRun, blockedReason, headingLevel }) => {
  const { t } = useTranslation();
  return (
    <EmptyState
      headingLevel={headingLevel}
      titleText={t("agentic.planRun.emptyTitle")}
      variant={EmptyStateVariant.xs}
    >
      {onRun != null && (
        <EmptyStateFooter>
          <EmptyStateActions>
            <RunMigrationPlanButton
              blockedReason={blockedReason}
              onClick={onRun}
            />
          </EmptyStateActions>
        </EmptyStateFooter>
      )}
    </EmptyState>
  );
};
