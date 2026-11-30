import * as React from "react";
import { Control, FieldArrayWithId } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { Button, Content, Stack, StackItem } from "@patternfly/react-core";
import { PlusCircleIcon } from "@patternfly/react-icons";
import textStyles from "@patternfly/react-styles/css/utilities/Text/text";

import { Agent, ModelProjection } from "@app/agentic";

import { StageCard } from "../components/stage-card";

import { PlanFormValues } from "./plan-form";

export interface StagesStepProps {
  control: Control<PlanFormValues>;
  stageFields: FieldArrayWithId<PlanFormValues, "stages", "formKey">[];
  /** Undefined while the agents query loads or after it failed. */
  agents: Agent[] | undefined;
  isLoadingAgents: boolean;
  /** Undefined while the models query loads or after it failed. */
  models: ModelProjection[] | undefined;
  isStageExpanded: (index: number) => boolean;
  onToggleStage: (formKey: string) => void;
  onAddStage: () => void;
  onMoveStage: (index: number, destination: number) => void;
  onRemoveStage: (index: number) => void;
  /** The modal box the agent menus are appended to. */
  menuAppendTo: () => HTMLElement;
}

/** The Stages step: one card per stage, in run order, and Add stage. */
export const StagesStep: React.FC<StagesStepProps> = ({
  control,
  stageFields,
  agents,
  isLoadingAgents,
  models,
  isStageExpanded,
  onToggleStage,
  onAddStage,
  onMoveStage,
  onRemoveStage,
  menuAppendTo,
}) => {
  const { t } = useTranslation();
  return (
    <Stack hasGutter>
      <StackItem>
        <Content component="p" className={textStyles.textColorSubtle}>
          {t("agentic.plan.stagesDescription")}
        </Content>
      </StackItem>
      {stageFields.map((field, index) => (
        <StackItem key={field.formKey}>
          <StageCard
            control={control}
            index={index}
            formKey={field.formKey}
            agents={agents}
            isLoadingAgents={isLoadingAgents}
            models={models}
            isExpanded={isStageExpanded(index)}
            onExpand={() => onToggleStage(field.formKey)}
            onRemove={() => onRemoveStage(index)}
            onMoveUp={() => onMoveStage(index, index - 1)}
            onMoveDown={() => onMoveStage(index, index + 1)}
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
          onClick={onAddStage}
        >
          {t("agentic.plan.addStage")}
        </Button>
      </StackItem>
    </Stack>
  );
};
