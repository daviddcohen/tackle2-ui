import * as React from "react";
import { Control, useController, useWatch } from "react-hook-form";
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
import { css } from "@patternfly/react-styles";
import flex from "@patternfly/react-styles/css/utilities/Flex/flex";
import textStyles from "@patternfly/react-styles/css/utilities/Text/text";

import { DevPaths } from "@app/Paths";
import {
  Agent,
  ModelProjection,
  agentHasNoModel,
  agentModels,
  isUsableModel,
} from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { claimEscapeForOpenMenu } from "@app/components/FilterToolbar/components/selectUtils";
import {
  HookFormPFGroupController,
  HookFormPFTextArea,
  HookFormPFTextInput,
} from "@app/components/HookFormPFFields";
import { useLinkComponent } from "@app/hooks/useLinkComponent";

import { useAgentSkillsSummary } from "../../agents/agent-skills-summary";
import { PlanFormValues } from "../plan-wizard/plan-form";

export interface StageCardProps {
  control: Control<PlanFormValues>;
  index: number;
  formKey: string;
  /** Undefined while the agents load or after that failed. */
  agents: Agent[] | undefined;
  isLoadingAgents: boolean;
  /** Undefined while the models load or after that failed. */
  models: ModelProjection[] | undefined;
  isExpanded: boolean;
  onExpand: () => void;
  onRemove: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  canRemove: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  /**
   * The agent menu is appended to this element, so that the card does not clip
   * it.
   */
  menuAppendTo: () => HTMLElement;
}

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
  // Escape in the open agent menu closes the menu and not the wizard.
  const onAgentEscape = (event: React.KeyboardEvent<HTMLElement>) => {
    if (claimEscapeForOpenMenu(event, isAgentSelectOpen)) {
      setIsAgentSelectOpen(false);
      agentToggleRef.current?.focus();
    }
  };
  const idPrefix = `stage-${formKey}`;
  const stage = useWatch({ control, name: `stages.${index}` });
  // The Hub identifies a saved stage by its name, so the stage cannot be
  // renamed without display names.
  const isNameLocked = !capabilities.entityDescriptions && stage.id != null;
  const number = index + 1;

  const selectedAgent = agents?.find((agent) => agent.id === stage.agentId);
  const title = stage.name.trim()
    ? t("agentic.plan.stageTitle", {
        number,
        stage: stage.name.trim(),
      })
    : t("agentic.plan.stageNumber", { number });
  const stageLabel =
    stage.name.trim() || t("agentic.plan.stageNumber", { number });

  // The form keeps the name of the picked agent, because the agents list may
  // not have it.
  const { field: agentNameField } = useController({
    control,
    name: `stages.${index}.agentName`,
  });
  const agentName = selectedAgent?.name ?? stage.agentName;

  const sortedAgents = [...(agents ?? [])].sort((a, b) =>
    a.name.localeCompare(b.name)
  );
  const hasNoAgents = agents?.length === 0;
  const agentsLink = useLinkComponent(DevPaths.agents);
  const agentSkillsSummary = useAgentSkillsSummary();
  const skillsSummary = (agent: Agent) =>
    agentSkillsSummary(agent) ?? t("agentic.plan.agentNoSkills");
  const modelName = (agent: Agent) =>
    agentHasNoModel(agent)
      ? t("terms.none")
      : agentModels(agent)
          .map(
            ({ id, name }) =>
              models?.find((model) => model.id === id)?.name ?? name
          )
          .join(", ");

  // An agent with no model of its own can run on any usable one.
  const ownModels = selectedAgent ? agentModels(selectedAgent) : [];
  const hasUsableModel =
    models == null ||
    models.some(
      (model) =>
        isUsableModel(model) &&
        (ownModels.length === 0 || ownModels.some(({ id }) => id === model.id))
    );
  const agentWarning =
    selectedAgent == null || hasUsableModel
      ? undefined
      : agentHasNoModel(selectedAgent)
        ? t("agentic.plan.agentNoModel", { agent: selectedAgent.name })
        : t("agentic.plan.modelNotVerified", {
            model: modelName(selectedAgent),
          });

  const moveUpLabel = t("agentic.plan.moveStageUp", { stage: stageLabel });
  const moveDownLabel = t("agentic.plan.moveStageDown", { stage: stageLabel });
  const removeLabel = t("agentic.plan.removeStage", { stage: stageLabel });

  return (
    <Card isCompact isExpanded={isExpanded} id={`${idPrefix}-card`}>
      <CardHeader
        // On a narrow screen the actions go under the title. `hasWrap` would
        // also move the title on a wide one.
        className={css(flex.flexWrap, flex.flexNowrapOnMd)}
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
                  // The buttons stay focusable when they are disabled, so that
                  // focus stays on the one that moved the stage to an end of
                  // the list.
                  isAriaDisabled={!canMoveUp}
                  icon={<ArrowUpIcon />}
                />
              </Tooltip>
              <Tooltip content={moveDownLabel}>
                <Button
                  variant="plain"
                  aria-label={moveDownLabel}
                  onClick={onMoveDown}
                  isAriaDisabled={!canMoveDown}
                  icon={<ArrowDownIcon />}
                />
              </Tooltip>
              <Tooltip content={removeLabel}>
                <Button
                  variant="plain"
                  aria-label={removeLabel}
                  onClick={onRemove}
                  isAriaDisabled={!canRemove}
                  icon={<MinusCircleIcon />}
                />
              </Tooltip>
            </Flex>
          ),
          hasNoOffset: true,
        }}
      >
        <CardTitle>
          {/* The label wraps on a narrow screen, so that the actions stay in
              the card. */}
          <Flex
            spaceItems={{ default: "spaceItemsSm" }}
            alignItems={{ default: "alignItemsCenter" }}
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
        {!isExpanded && !isLoadingAgents && agentName != null && (
          <Content component="small" className={textStyles.textColorSubtle}>
            {t("agentic.plan.runBy", { agent: agentName })}
          </Content>
        )}
        {/* A closed card still says why Next is disabled. */}
        {!isExpanded && isLoadingAgents && (
          <Content component="small" className={textStyles.textColorSubtle}>
            {t("agentic.plan.loadingAgents")}
          </Content>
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
              isRequired={!isNameLocked}
              // The field is read-only and not disabled, so that its text can
              // be focused and copied.
              readOnlyVariant={isNameLocked ? "default" : undefined}
              helperText={
                isNameLocked ? t("agentic.common.nameReadOnly") : undefined
              }
            />
            <HookFormPFGroupController
              control={control}
              name={`stages.${index}.agentId`}
              label={t("terms.agent")}
              fieldId={`${idPrefix}-agent`}
              isRequired
              // The field shows no error, because its empty toggle already says
              // "Select an agent".
              errorsSuppressed
              helperText={
                hasNoAgents && (
                  <>
                    {t("agentic.plan.noAgents")}{" "}
                    <Button variant="link" isInline component={agentsLink}>
                      {t("agentic.plan.goToAgents")}
                    </Button>
                  </>
                )
              }
              renderInput={({ field: { value, onChange } }) => (
                <>
                  <Select
                    id={`${idPrefix}-agent-select`}
                    popperProps={{ appendTo: menuAppendTo }}
                    isScrollable
                    maxMenuHeight="16rem"
                    isOpen={isAgentSelectOpen}
                    onOpenChange={setIsAgentSelectOpen}
                    // Focus returns to the toggle, because the picked option
                    // disappears with the menu.
                    shouldFocusToggleOnSelect
                    selected={value ?? undefined}
                    onSelect={(_event, selected) => {
                      onChange(String(selected));
                      agentNameField.onChange(
                        agents?.find((agent) => agent.id === selected)?.name
                      );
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
                          isDisabled={agents == null || hasNoAgents}
                          aria-describedby={
                            hasNoAgents ? `${idPrefix}-agent-helper` : undefined
                          }
                          isFullWidth
                        >
                          {isLoadingAgents
                            ? t("agentic.plan.loadingAgents")
                            : (agentName ?? t("agentic.plan.selectAgent"))}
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
                  {agentWarning != null && (
                    <FormHelperText>
                      <HelperText>
                        <HelperTextItem variant="warning">
                          {agentWarning}
                        </HelperTextItem>
                      </HelperText>
                    </FormHelperText>
                  )}
                </>
              )}
            />
            <HookFormPFTextArea
              control={control}
              name={`stages.${index}.instructions`}
              label={t("terms.instructions")}
              fieldId={`${idPrefix}-instructions`}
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
                  // Without durable approvals a request reaches only an open
                  // stage page, and it is denied when nobody answers it.
                  label={
                    capabilities.stageApproval
                      ? t("agentic.plan.requireApproval")
                      : t("agentic.plan.requireApprovalLive")
                  }
                  description={
                    capabilities.stageApproval
                      ? undefined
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
