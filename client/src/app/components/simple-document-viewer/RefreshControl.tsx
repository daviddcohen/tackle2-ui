import * as React from "react";
import { useTranslation } from "react-i18next";
import { CodeEditorControl } from "@patternfly/react-code-editor";
import { UndoIcon } from "@patternfly/react-icons";
import "./SimpleDocumentViewer.css";

export const RefreshControl: React.FC<{
  refetch: () => void;
  isVisible: boolean;
  /** Accessible name; defaults to "Refresh". */
  ariaLabel?: string;
  /** Tooltip text; defaults to "Refresh". */
  tooltip?: string;
}> = ({ refetch, isVisible, ariaLabel, tooltip }) => {
  const { t } = useTranslation();
  return (
    <CodeEditorControl
      icon={<UndoIcon />}
      aria-label={ariaLabel ?? t("terms.refresh")}
      tooltipProps={{ content: tooltip ?? t("terms.refresh") }}
      onClick={refetch}
      isVisible={isVisible}
    />
  );
};
