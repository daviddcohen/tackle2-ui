import * as React from "react";
import { useTranslation } from "react-i18next";
import { Button, ModalFooter } from "@patternfly/react-core";

import { PREFLIGHT_FORM_ID } from "./preflight-run-options";

interface PreflightFooterProps {
  /**
   * `run`: Run and Cancel; `loading`: Cancel while the readiness loads;
   * `close`: nothing to submit, one secondary Close.
   */
  mode: "run" | "loading" | "close";
  startCount: number;
  canRun: boolean;
  isStarting: boolean;
  onClose: () => void;
}

/** The Run migration plan dialog's buttons. Run submits the run options form. */
export const PreflightFooter: React.FC<PreflightFooterProps> = ({
  mode,
  startCount,
  canRun,
  isStarting,
  onClose,
}) => {
  const { t } = useTranslation();
  return (
    <ModalFooter>
      {mode === "run" && (
        <Button
          type="submit"
          form={PREFLIGHT_FORM_ID}
          variant="primary"
          isDisabled={!canRun || isStarting}
          isLoading={isStarting}
        >
          {t("agentic.execution.startReady", { count: startCount })}
        </Button>
      )}
      {mode === "close" ? (
        <Button variant="secondary" onClick={onClose}>
          {t("actions.close")}
        </Button>
      ) : (
        <Button variant="link" onClick={onClose}>
          {t("actions.cancel")}
        </Button>
      )}
    </ModalFooter>
  );
};
