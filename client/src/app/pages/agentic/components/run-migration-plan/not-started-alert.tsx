import * as React from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { Alert, AlertActionLink, Content } from "@patternfly/react-core";
import spacing from "@patternfly/react-styles/css/utilities/Spacing/spacing";

import { DevPaths } from "@app/Paths";
import { startedRunsState } from "@app/pages/agentic/plan-runs/plan-runs-paths";

/**
 * How many applications did not start; their rows say why. Focused when it
 * appears, so the answer is read where Run left the user.
 */
export const NotStartedAlert: React.FC<{
  /** 0 once the runs the Hub gave no answer for are all found. */
  count: number;
  /** One of them can still start. */
  canRetry: boolean;
  /** The dialog's start id, once any run started or may have. */
  startedId?: string;
  onClose: () => void;
}> = ({ count, canRetry, startedId, onClose }) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const ref = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    ref.current?.focus();
  }, []);
  return (
    <div ref={ref} tabIndex={-1} className={spacing.mbLg}>
      <Alert
        isInline
        variant={count > 0 ? "danger" : "success"}
        component="h2"
        title={
          count > 0
            ? t("agentic.execution.partialStartTitle", { count })
            : t("agentic.execution.startDialog.allStarted")
        }
        actionLinks={
          startedId != null ? (
            <AlertActionLink
              onClick={() => {
                // The landing can be the page the dialog opened on.
                onClose();
                navigate(DevPaths.planRuns, {
                  state: startedRunsState,
                });
              }}
            >
              {t("agentic.execution.startDialog.viewStartedRuns")}
            </AlertActionLink>
          ) : undefined
        }
      >
        {count > 0 && canRetry && startedId != null && (
          <Content component="p">{t("agentic.runWizard.retryKeeps")}</Content>
        )}
      </Alert>
    </div>
  );
};
