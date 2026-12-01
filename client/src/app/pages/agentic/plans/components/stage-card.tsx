import * as React from "react";
import { Control, useWatch } from "react-hook-form";
import { useTranslation } from "react-i18next";
import {
  Button,
  Card,
  CardBody,
  CardExpandableContent,
  CardHeader,
  CardTitle,
  Checkbox,
  Content,
  Flex,
  FlexItem,
  Form,
  FormHelperText,
  HelperText,
  HelperTextItem,
  Label,
  MenuToggle,
  Select,
  SelectList,
  SelectOption,
  Tooltip,
} from "@patternfly/react-core";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  MinusCircleIcon,
} from "@patternfly/react-icons";
import textStyles from "@patternfly/react-styles/css/utilities/Text/text";

import {
  Agent,
  ModelProjection,
  agentHasNoModel,
  isUsableModel,
} from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { claimEscapeForOpenMenu } from "@app/components/FilterToolbar/components/selectUtils";
import {
  HookFormPFGroupController,
  HookFormPFTextArea,
  HookFormPFTextInput,
} from "@app/components/HookFormPFFields";

import { useAgentSkillsSummary } from "../../agents/agent-skills-summary";
import { PlanFormValues } from "../plan-wizard/plan-form";

export interface StageCardProps {
  control: Control<PlanFormValues>;
  /** The stage's position in the form; its number is `index + 1`. */
  index: number;
  /** Stable while the wizard is open: the ids of the card's elements. */
  formKey: string;
  /** Undefined while the agents query loads or after it failed. */
  agents: Agent[] | undefined;
  isLoadingAgents: boolean;
  /** Undefined while the models query loads or after it failed (no provider or marker then). */
  models: ModelProjection[] | undefined;
  isExpanded: boolean;
  onExpand: () => void;
  onRemove: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  canRemove: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  /** The modal box the agent menu is appended to, so the card does not clip it. */
  menuAppendTo: () => HTMLElement;
}

/**
 * One stage of the plan wizard: an expandable
 * compact card whose header names the stage ("Stage 1: Prepare proposal"),
 * marks "Requires approval", says which agent runs it while collapsed, and
 * holds plain Move up, Move down and Remove buttons.
 */
export const StageCard: React.FC<StageCardProps> = ({
  control,
  index,
  formKey,
  agents,
  isLoadingAgents,
  models,
  isExpanded,
  onExpand,
  onRemove,
  onMoveUp,
  onMoveDown,
  canRemove,
  canMoveUp,
  canMoveDown,
  menuAppendTo,
}) => {
  const { t } = useTranslation();
  const [isAgentSelectOpen, setIsAgentSelectOpen] = React.useState(false);
  const agentToggleRef = React.useRef<HTMLButtonElement>(null);
  // Escape in the open agent menu closes the menu, not the wizard.
  const onAgentEscape = (event: React.KeyboardEvent<HTMLElement>) => {
    if (claimEscapeForOpenMenu(event, isAgentSelectOpen)) {
      setIsAgentSelectOpen(false);
      agentToggleRef.current?.focus();
    }
  };
  const idPrefix = `stage-${formKey}`;
  const stage = useWatch({ control, name: `stages.${index}` });
  // A saved stage's name is its key in the plan: without display names the
  // Hub cannot rename it (a changed name would be dropped on save).
  const isNameLocked = !capabilities.entityDescriptions && stage.id != null;
  const number = index + 1;

  const selectedAgent = agents?.find((agent) => agent.id === stage.agentId);
  const selectedModel = models?.find(
    (model) => model.id === selectedAgent?.model.id
  );
  const title = stage.name.trim()
    ? t("agentic.plan.stageTitle", {
        number,
        stage: stage.name.trim(),
      })
    : t("agentic.plan.stageNumber", { number });
  const stageLabel =
    stage.name.trim() || t("agentic.plan.stageNumber", { number });

  const sortedAgents = [...(agents ?? [])].sort((a, b) =>
    a.name.localeCompare(b.name)
  );
  const agentSkillsSummary = useAgentSkillsSummary();
  const skillsSummary = (agent: Agent) =>
    agentSkillsSummary(agent) ?? t("agentic.plan.agentNoSkills");
  // What is attached to the agent; what each stage gets is the Skills step's.
  const agentSkillsHelper = (agent: Agent) => {
    const summary = agentSkillsSummary(agent);
    return (
      <HelperTextItem>
        {summary != null
          ? t("agentic.plan.agentHasSkills", {
              agent: agent.name,
              skills: summary,
            })
          : t("agentic.plan.agentHasNoSkills", { agent: agent.name })}
      </HelperTextItem>
    );
  };
  // One line: the model and the skills, without the agent's name again.
  const agentModelAndSkills = (agent: Agent) => {
    const model =
      selectedModel != null
        ? t("agentic.plan.modelWithProvider", {
            model: selectedModel.name,
            provider: selectedModel.provider.name,
          })
        : agent.model.name;
    const summary = agentSkillsSummary(agent);
    return summary != null
      ? t("agentic.plan.agentModelAndSkills", { model, skills: summary })
      : t("agentic.plan.agentModelNoSkills", { model });
  };
  const modelName = (agent: Agent) =>
    agentHasNoModel(agent)
      ? t("terms.none")
      : (models?.find((model) => model.id === agent.model.id)?.name ??
        agent.model.name);

  const agentHelper = isLoadingAgents ? (
    <HelperTextItem>{t("agentic.plan.loadingAgents")}</HelperTextItem>
  ) : agents == null ? (
    <HelperTextItem variant="error">
      {t("agentic.plan.agentsLoadFailed")}
    </HelperTextItem>
  ) : selectedAgent == null ? (
    <HelperTextItem>{t("agentic.plan.agentSelectHelper")}</HelperTextItem>
  ) : agentHasNoModel(selectedAgent) ? (
    <>
      <HelperTextItem variant="warning">
        {t("agentic.plan.agentNoModel", { agent: selectedAgent.name })}
      </HelperTextItem>
      {agentSkillsHelper(selectedAgent)}
    </>
  ) : models != null && !isUsableModel(selectedModel) ? (
    <>
      {/* A model the models query does not list is not verified either (getStagesWithUnverifiedModel). */}
      <HelperTextItem variant="warning">
        {t("agentic.plan.agentModelNotVerified", {
          agent: selectedAgent.name,
          model: modelName(selectedAgent),
        })}
      </HelperTextItem>
      {agentSkillsHelper(selectedAgent)}
    </>
  ) : (
    <HelperTextItem>{agentModelAndSkills(selectedAgent)}</HelperTextItem>
  );

  const moveUpLabel = t("agentic.plan.moveStageUp", { stage: stageLabel });
  const moveDownLabel = t("agentic.plan.moveStageDown", { stage: stageLabel });
  const removeLabel = t("agentic.plan.removeStage", { stage: stageLabel });

  return (
    <Card isCompact isExpanded={isExpanded} id={`${idPrefix}-card`}>
      <CardHeader
        onExpand={onExpand}
        toggleButtonProps={{
          id: `${idPrefix}-toggle`,
          "aria-label": t("agentic.plan.stageDetails", { stage: title }),
          "aria-expanded": isExpanded,
        }}
        actions={{
          actions: (
            <Flex
              spaceItems={{ default: "spaceItemsNone" }}
              flexWrap={{ default: "nowrap" }}
            >
              <Tooltip content={moveUpLabel}>
                <Button
                  variant="plain"
                  aria-label={moveUpLabel}
                  onClick={onMoveUp}
                  isDisabled={!canMoveUp}
                  icon={<ArrowUpIcon />}
                />
              </Tooltip>
              <Tooltip content={moveDownLabel}>
                <Button
                  variant="plain"
                  aria-label={moveDownLabel}
                  onClick={onMoveDown}
                  isDisabled={!canMoveDown}
                  icon={<ArrowDownIcon />}
                />
              </Tooltip>
              <Tooltip content={removeLabel}>
                <Button
                  variant="plain"
                  aria-label={removeLabel}
                  onClick={onRemove}
                  isDisabled={!canRemove}
                  icon={<MinusCircleIcon />}
                />
              </Tooltip>
            </Flex>
          ),
          hasNoOffset: true,
        }}
      >
        <CardTitle>
          <Flex
            spaceItems={{ default: "spaceItemsSm" }}
            alignItems={{ default: "alignItemsCenter" }}
            flexWrap={{ default: "nowrap" }}
          >
            <FlexItem>{title}</FlexItem>
            {stage.requiresApproval && (
              <FlexItem>
                <Label
                  variant="outline"
                  isCompact
                  className={textStyles.fontWeightNormal}
                >
                  {t("agentic.plan.requiresApproval")}
                </Label>
              </FlexItem>
            )}
          </Flex>
        </CardTitle>
        {!isExpanded && selectedAgent != null && (
          <Content component="small" className={textStyles.textColorSubtle}>
            {t("agentic.plan.runBy", { agent: selectedAgent.name })}
          </Content>
        )}
        {/* A closed card still says why Next is disabled. */}
        {!isExpanded && agents == null && (
          <HelperText>{agentHelper}</HelperText>
        )}
      </CardHeader>
      <CardExpandableContent>
        <CardBody>
          <Form onSubmit={(event) => event.preventDefault()}>
            <HookFormPFTextInput
              control={control}
              name={`stages.${index}.name`}
              label={t("agentic.plan.stageName")}
              fieldId={`${idPrefix}-name`}
              isRequired
              isDisabled={isNameLocked}
              helperText={
                isNameLocked ? t("agentic.common.nameReadOnly") : undefined
              }
            />
            <HookFormPFGroupController
              control={control}
              name={`stages.${index}.agentId`}
              label={t("agentic.entity.agent")}
              fieldId={`${idPrefix}-agent`}
              isRequired
              // The helper below says why an agent is missing.
              errorsSuppressed
              renderInput={({ field: { value, onChange } }) => (
                <>
                  <Select
                    id={`${idPrefix}-agent-select`}
                    popperProps={{ appendTo: menuAppendTo }}
                    isScrollable
                    maxMenuHeight="16rem"
                    isOpen={isAgentSelectOpen}
                    onOpenChange={setIsAgentSelectOpen}
                    selected={value ?? undefined}
                    onSelect={(_event, selected) => {
                      onChange(String(selected));
                      setIsAgentSelectOpen(false);
                    }}
                    toggle={{
                      toggleRef: agentToggleRef,
                      toggleNode: (
                        <MenuToggle
                          ref={agentToggleRef}
                          id={`${idPrefix}-agent`}
                          onClick={() =>
                            setIsAgentSelectOpen(!isAgentSelectOpen)
                          }
                          onKeyDownCapture={onAgentEscape}
                          isExpanded={isAgentSelectOpen}
                          isDisabled={agents == null}
                          isFullWidth
                        >
                          {selectedAgent?.name ?? t("agentic.plan.selectAgent")}
                        </MenuToggle>
                      ),
                    }}
                  >
                    <SelectList
                      aria-label={t("agentic.plan.agentsList")}
                      onKeyDownCapture={onAgentEscape}
                    >
                      {sortedAgents.map((agent) => (
                        <SelectOption
                          key={agent.id}
                          value={agent.id}
                          description={t("agentic.plan.agentOption", {
                            model: modelName(agent),
                            skills: skillsSummary(agent),
                          })}
                        >
                          {agent.name}
                        </SelectOption>
                      ))}
                    </SelectList>
                  </Select>
                  <FormHelperText>
                    <HelperText>{agentHelper}</HelperText>
                  </FormHelperText>
                </>
              )}
            />
            <HookFormPFTextArea
              control={control}
              name={`stages.${index}.instructions`}
              label={t("agentic.plan.instructions")}
              fieldId={`${idPrefix}-instructions`}
              helperText={t("agentic.plan.instructionsHelper")}
              rows={3}
              resizeOrientation="vertical"
            />
            <HookFormPFGroupController
              control={control}
              name={`stages.${index}.requiresApproval`}
              fieldId={`${idPrefix}-approval`}
              renderInput={({ field: { value, onChange } }) => (
                <Checkbox
                  id={`${idPrefix}-approval`}
                  // Without durable approvals the ask lives in the stage's
                  // live session, before each action: with nobody attached
                  // the harness denies it at once, and one no one answers in
                  // time is denied.
                  label={
                    capabilities.stageApproval
                      ? t("agentic.plan.requireApproval")
                      : t("agentic.plan.requireApprovalLive")
                  }
                  description={
                    capabilities.stageApproval
                      ? t("agentic.plan.requireApprovalDescription")
                      : t("agentic.plan.requireApprovalDescriptionLive")
                  }
                  isChecked={value}
                  onChange={(_event, checked) => onChange(checked)}
                />
              )}
            />
          </Form>
        </CardBody>
      </CardExpandableContent>
    </Card>
  );
};
