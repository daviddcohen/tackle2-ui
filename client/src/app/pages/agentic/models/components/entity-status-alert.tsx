import * as React from "react";
import { useTranslation } from "react-i18next";
import { Alert, Content, Skeleton } from "@patternfly/react-core";

import { VerificationStatus } from "@app/agentic";

/** What uses the entity an edit form changes, as far as it is known. */
interface EntityUsage {
  isLoaded: boolean;
  isError: boolean;
  /** How many use it, once loaded. */
  count: number;
}

export interface EntityStatusAlertProps {
  status: VerificationStatus;
  /** The alert title of an entity that is not verified. */
  titles: Record<Exclude<VerificationStatus, "verified">, string>;
  /** The status sentence (`verificationStatusText`). */
  statusText: string;
  /** A sentence after the status and before the usage, such as when it was last verified. */
  details?: string;
  usage: EntityUsage;
  /** What an edit means for the entity's users, and the sentence for usage that failed to load. */
  usageMessages: { inUse: (count: number) => string; unchecked: string };
}

/**
 * The alert above a Model or model provider edit form. One alert carries
 * both the status of an entity that is not verified and what an edit means
 * for the entities using it, so the modal never stacks two. A verified
 * entity gets only the usage warning. While usage loads a skeleton stands
 * in for its sentence, so the entity never looks unused before it is known.
 *
 * Its title is an `h2`: the modal's title is the `h1`.
 */
export const EntityStatusAlert: React.FC<EntityStatusAlertProps> = ({
  status,
  titles,
  statusText,
  details,
  usage,
  usageMessages,
}) => {
  const { t } = useTranslation();
  const isUsageLoading = !usage.isLoaded && !usage.isError;
  const usageText = isUsageLoading
    ? undefined
    : !usage.isLoaded
      ? usageMessages.unchecked
      : usage.count > 0
        ? usageMessages.inUse(usage.count)
        : undefined;
  const usageSkeleton = isUsageLoading ? (
    <Skeleton width="50%" screenreaderText={t("terms.loading")} />
  ) : null;

  if (status === "verified") {
    return usageText != null ? (
      <Alert
        isInline
        isPlain
        variant="warning"
        component="h2"
        title={usageText}
      />
    ) : (
      usageSkeleton
    );
  }
  const after = [details, usageText].filter(Boolean).join(" ");
  return (
    <Alert
      isInline
      isPlain
      variant={status === "unreachable" ? "danger" : "info"}
      component="h2"
      title={titles[status]}
    >
      <Content>
        <Content component="p">{statusText}</Content>
        {after !== "" && <Content component="p">{after}</Content>}
        {usageSkeleton}
      </Content>
    </Alert>
  );
};
