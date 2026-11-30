import * as React from "react";
import { useTranslation } from "react-i18next";
import { Alert, AlertActionLink } from "@patternfly/react-core";

import { LinkTarget } from "@app/hooks/useBreadcrumbs";
import { useLinkComponent } from "@app/hooks/useLinkComponent";

/** The run could not be read, so its alert cannot say what it needs. */
export const RunUnavailableAlert: React.FC<{ to: LinkTarget }> = ({ to }) => {
  const { t } = useTranslation();
  const link = useLinkComponent(to);
  return (
    <Alert
      variant="danger"
      isInline
      component="h2"
      title={t("agentic.execution.planRunUnavailable")}
      actionLinks={
        <AlertActionLink component={link}>
          {t("agentic.execution.viewPlanRun")}
        </AlertActionLink>
      }
    />
  );
};
