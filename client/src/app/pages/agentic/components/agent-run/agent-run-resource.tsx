import * as React from "react";
import { dump } from "js-yaml";
import { useTranslation } from "react-i18next";
import { CodeEditor, Language } from "@patternfly/react-code-editor";
import {
  Alert,
  AlertActionLink,
  EmptyState,
  Spinner,
} from "@patternfly/react-core";
import { css } from "@patternfly/react-styles";
import flex from "@patternfly/react-styles/css/utilities/Flex/flex";
import spacing from "@patternfly/react-styles/css/utilities/Spacing/spacing";

import "@app/components/simple-document-viewer/SimpleDocumentViewer.css";
import { RunStatus, StageAgentRun } from "@app/agentic";
import type { AgentRun } from "@app/api/agentic/contract";
import { LanguageToggle } from "@app/components/simple-document-viewer/LanguageToggle";
import { RefreshControl } from "@app/components/simple-document-viewer/RefreshControl";
import { useKeepEditorPlace } from "@app/components/simple-document-viewer/follow-tail";
import { useFetchAgentRunResource } from "@app/queries/agentic";

import { FILLS_FULL_HEIGHT_VIEW } from "./full-height-view";

const LANGUAGES = [Language.yaml, Language.json];

/**
 * Leaves out `metadata.managedFields`, as `kubectl get -o yaml` does, because it
 * can be longer than the rest.
 */
const toResourceDocument = (resource: AgentRun, language: Language): string => {
  const { managedFields: _managedFields, ...metadata } =
    resource.metadata as AgentRun["metadata"] & { managedFields?: unknown };
  const shown = { ...resource, metadata };
  return language === Language.json
    ? JSON.stringify(shown, null, 2)
    : dump(shown, { noRefs: true, lineWidth: -1 });
};

export interface AgentRunResourceProps {
  agentRun: StageAgentRun;
  phase: RunStatus;
}

/**
 * The AgentRun resource as YAML or JSON, in the same viewer as Task details.
 */
export const AgentRunResource: React.FC<AgentRunResourceProps> = ({
  agentRun,
  phase,
}) => {
  const { t } = useTranslation();
  const {
    agentRun: resource,
    isLoading,
    fetchError,
    refetch,
  } = useFetchAgentRunResource(agentRun.name, phase);
  const [language, setLanguage] = React.useState(Language.yaml);

  const code = React.useMemo(
    () =>
      resource != null ? toResourceDocument(resource, language) : undefined,
    [resource, language]
  );

  // A refresh keeps the reader's place. Another resource or language starts at
  // the top.
  const keepPlace = useKeepEditorPlace(`${agentRun.name}/${language}`, code);

  const errorAlert = fetchError != null && (
    <Alert
      component="h2"
      isInline
      variant="danger"
      title={t("agentic.agentRun.resource.errorTitle")}
      actionLinks={
        <AlertActionLink onClick={() => refetch()}>
          {t("agentic.fetchError.tryAgain")}
        </AlertActionLink>
      }
    />
  );
  if (errorAlert && resource == null) return errorAlert;

  // Only the document fills the view. The loading state keeps its own height.
  return (
    <div
      className={css(
        "simple-task-viewer-container",
        code != null ? FILLS_FULL_HEIGHT_VIEW : flex.flexGrow_0
      )}
    >
      {errorAlert && <div className={spacing.mbSm}>{errorAlert}</div>}
      <CodeEditor
        className="simple-task-viewer-code"
        isReadOnly
        isDarkTheme
        isLineNumbersVisible
        isCopyEnabled
        isDownloadEnabled
        copyButtonAriaLabel={t("agentic.agentRun.resource.copy")}
        copyButtonToolTipText={t("agentic.agentRun.resource.copy")}
        copyButtonSuccessTooltipText={t("agentic.agentRun.resource.copied")}
        downloadButtonAriaLabel={t("agentic.agentRun.download")}
        downloadButtonToolTipText={t("agentic.agentRun.download")}
        downloadFileName={agentRun.name}
        height="100%"
        language={language}
        code={code}
        showEditor={code != null}
        onEditorDidMount={keepPlace}
        emptyState={
          <div className="simple-task-viewer-empty-state">
            <EmptyState
              headingLevel="h2"
              icon={Spinner}
              titleText={t("agentic.agentRun.resource.loading")}
              variant="sm"
            />
          </div>
        }
        customControls={[
          <RefreshControl
            key="refresh"
            isVisible={!isLoading && code != null}
            refetch={() => refetch()}
            ariaLabel={t("agentic.agentRun.resource.refresh")}
            tooltip={t("agentic.agentRun.resource.refresh")}
          />,
          <LanguageToggle
            key="language"
            code={code}
            supportedLanguages={LANGUAGES}
            currentLanguage={language}
            setCurrentLanguage={setLanguage}
            ariaLabel={t("agentic.agentRun.resource.format")}
          />,
        ]}
      />
    </div>
  );
};
