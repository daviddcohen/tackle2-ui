import * as React from "react";
import { useTranslation } from "react-i18next";
import { Button, Content, Stack, StackItem } from "@patternfly/react-core";
import { PlusCircleIcon } from "@patternfly/react-icons";
import accessibility from "@patternfly/react-styles/css/utilities/Accessibility/accessibility";

import { StageCard } from "../components/stage-card";

import type { PlanWizardForm } from "./use-plan-wizard-form";

export interface StagesStepProps {
  form: PlanWizardForm;
  /** This alert says why Next waits. */
  agentsLoadError?: React.ReactNode;
  /**
   * The agent menus are appended to this element, so that the stage cards do
   * not clip them.
   */
  menuAppendTo: () => HTMLElement;
}

export const StagesStep: React.FC<StagesStepProps> = ({
  form,
  agentsLoadError,
  menuAppendTo,
}) => {
  const { t } = useTranslation();
  const { stageFields, agentsAndModels } = form;
  return (
    <Stack hasGutter>
      {/* The region is always rendered, so that a screen reader announces a
          move. */}
      <Content
        component="p"
        aria-live="polite"
        className={accessibility.screenReader}
      >
        {form.stageMoved}
      </Content>
      {agentsLoadError != null && <StackItem>{agentsLoadError}</StackItem>}
      {stageFields.map((field, index) => (
        <StackItem key={field.formKey}>
          <StageCard
            control={form.control}
            index={index}
            formKey={field.formKey}
            agents={agentsAndModels.agents}
            isLoadingAgents={agentsAndModels.isLoadingAgents}
            models={agentsAndModels.models}
            isExpanded={form.isStageExpanded(index)}
            onExpand={() => form.toggleStage(field.formKey)}
            onRemove={() => {
              // The Remove button disappears with its card, so focus moves to
              // the stage that takes its place, or to the last one.
              const beside = stageFields[index + 1] ?? stageFields[index - 1];
              form.removeStage(index);
              document
                .getElementById(`stage-${beside?.formKey}-toggle`)
                ?.focus();
            }}
            onMoveUp={() => form.moveStage(index, index - 1)}
            onMoveDown={() => form.moveStage(index, index + 1)}
            canRemove={stageFields.length > 1}
            canMoveUp={index > 0}
            canMoveDown={index < stageFields.length - 1}
            menuAppendTo={menuAppendTo}
          />
        </StackItem>
      ))}
      <StackItem>
        <Button
          variant="link"
          isInline
          icon={<PlusCircleIcon />}
          // Focus stays in the empty name of the new stage during the press.
          // Leaving that field would show its error and move this button from
          // under the pointer.
          onMouseDown={(event) => event.preventDefault()}
          onClick={form.addStage}
        >
          {t("agentic.plan.addStage")}
        </Button>
      </StackItem>
    </Stack>
  );
};
