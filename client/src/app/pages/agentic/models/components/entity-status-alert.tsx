import * as React from "react";
import { Alert } from "@patternfly/react-core";

import { VerificationStatus } from "@app/agentic";

export interface EntityStatusAlertProps {
  status: VerificationStatus;
  title: string;
  /** From `verificationStatusText`: the reason, then what to do. */
  statusText: string;
}

/** Shows only where the user must act: the model or provider is unreachable. */
export const EntityStatusAlert: React.FC<EntityStatusAlertProps> = ({
  status,
  title,
  statusText,
}) =>
  status === "unreachable" ? (
    <Alert isInline isPlain variant="danger" component="h2" title={title}>
      {statusText}
    </Alert>
  ) : null;
