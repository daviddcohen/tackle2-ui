import * as React from "react";
import { useTranslation } from "react-i18next";
import {
  ActionList,
  ActionListGroup,
  ActionListItem,
  Button,
  HelperText,
  HelperTextItem,
  WizardFooterWrapper,
  useWizardContext,
} from "@patternfly/react-core";
import accessibility from "@patternfly/react-styles/css/utilities/Accessibility/accessibility";
import flex from "@patternfly/react-styles/css/utilities/Flex/flex";

import { APPLICATIONS_STEP_ID, NEXT_WAITS_ID } from "./run-dialog-elements";

interface StepFooterProps {
  isStarting: boolean;
  /** Cancel, or Close once any run started. */
  closeText: string;
  onClose: () => void;
}

/**
 * A step's footer as PatternFly's wizard lays it out, with a line of text
 * (`children`) beside the buttons, or under them on a narrow screen.
 */
const StepFooter: React.FC<
  StepFooterProps & {
    hasBack?: boolean;
    action: React.ReactNode;
    children?: React.ReactNode;
  }
> = ({ hasBack = true, action, isStarting, closeText, onClose, children }) => {
  const { t } = useTranslation();
  const { goToPrevStep } = useWizardContext();
  return (
    <WizardFooterWrapper>
      <ActionList className={flex.flexWrap}>
        <ActionListGroup>
          {hasBack && (
            <ActionListItem>
              <Button
                variant="secondary"
                onClick={goToPrevStep}
                isDisabled={isStarting}
              >
                {t("actions.back")}
              </Button>
            </ActionListItem>
          )}
          <ActionListItem>{action}</ActionListItem>
        </ActionListGroup>
        <ActionListGroup>
          <ActionListItem>
            <Button variant="link" onClick={onClose} isDisabled={isStarting}>
              {closeText}
            </Button>
          </ActionListItem>
        </ActionListGroup>
        {children != null && (
          <ActionListGroup className={flex.alignSelfCenter}>
            <ActionListItem>{children}</ActionListItem>
          </ActionListGroup>
        )}
      </ActionList>
    </WizardFooterWrapper>
  );
};

/**
 * The footer of the steps before the last. Next is aria-disabled, so it can be
 * reached with its reasons (`describedBy`).
 */
export const NextStepFooter: React.FC<
  StepFooterProps & {
    hasBack?: boolean;
    canContinue: boolean;
    describedBy?: string;
    /** What Next waits on. */
    waitsText?: string;
    statusText?: string;
  }
> = ({ canContinue, describedBy, waitsText, statusText, ...footer }) => {
  const { t } = useTranslation();
  const { goToNextStep } = useWizardContext();
  return (
    <StepFooter
      {...footer}
      action={
        <Button
          variant="primary"
          onClick={goToNextStep}
          isAriaDisabled={!canContinue || footer.isStarting}
          aria-describedby={describedBy}
        >
          {t("actions.next")}
        </Button>
      }
    >
      {/* Always there, so a change in the line is announced. */}
      <HelperText isLiveRegion>
        {waitsText != null ? (
          <HelperTextItem id={NEXT_WAITS_ID}>{waitsText}</HelperTextItem>
        ) : statusText != null ? (
          <HelperTextItem>{statusText}</HelperTextItem>
        ) : null}
      </HelperText>
    </StepFooter>
  );
};

/**
 * Step 3's footer. A start that leaves applications out goes back to step 1,
 * where the rows say why.
 */
export const RunStepFooter: React.FC<
  StepFooterProps & {
    canRun: boolean;
    /** What Run waits on. */
    waitsText?: string;
    progress?: { done: number; total: number };
    runCount: number;
    onRun: (onNotStarted: () => void) => void;
  }
> = ({ canRun, waitsText, progress, runCount, onRun, ...footer }) => {
  const { t } = useTranslation();
  const { goToStepById } = useWizardContext();
  const progressText = (done: number, total: number) =>
    t("agentic.execution.startDialog.progress", { done, total });
  return (
    <StepFooter
      {...footer}
      action={
        <Button
          variant="primary"
          onClick={() => onRun(() => goToStepById(APPLICATIONS_STEP_ID))}
          // Aria-disabled, so focus stays on Run while starting.
          isAriaDisabled={!canRun || footer.isStarting}
          aria-describedby={waitsText != null ? NEXT_WAITS_ID : undefined}
          isLoading={footer.isStarting}
        >
          {t("actions.run")}
        </Button>
      }
    >
      <HelperText>
        <HelperTextItem id={NEXT_WAITS_ID}>
          {progress != null
            ? progressText(progress.done, progress.total)
            : (waitsText ??
              t("agentic.execution.startDialog.startsAtOnce", {
                count: runCount,
              }))}
        </HelperTextItem>
      </HelperText>
      {/* Read at the start and the end only, not once per application. */}
      <HelperText isLiveRegion className={accessibility.screenReader}>
        {progress != null && (
          <HelperTextItem>
            {progressText(
              progress.done === progress.total ? progress.total : 0,
              progress.total
            )}
          </HelperTextItem>
        )}
      </HelperText>
    </StepFooter>
  );
};
