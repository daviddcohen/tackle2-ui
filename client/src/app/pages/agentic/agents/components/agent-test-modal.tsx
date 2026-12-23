import * as React from "react";
import { yupResolver } from "@hookform/resolvers/yup";
import { AxiosError } from "axios";
import { useForm, useWatch } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { generatePath } from "react-router";
import { array, object, string } from "yup";
import {
  Alert,
  Button,
  Checkbox,
  Form,
  FormHelperText,
  FormSection,
  HelperText,
  HelperTextItem,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
} from "@patternfly/react-core";

import { DevPaths } from "@app/Paths";
import {
  Agent,
  AgentParameter,
  ApplicationRunBlocker,
  Skill,
  agentHasNoModel,
  applicationRunBlocker,
  defaultTargetBranch,
  getRunModels,
  isUsableModel,
  toRunModel,
} from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { useHasSomeScopes } from "@app/auth";
import { adminViewScopes } from "@app/auth/roles-to-scopes";
import { FilterSelectOptionProps } from "@app/components/FilterToolbar/FilterToolbar";
import { MultiSelect } from "@app/components/FilterToolbar/components/MultiSelect";
import TypeaheadSelect from "@app/components/FilterToolbar/components/TypeaheadSelect";
import {
  HookFormPFGroupController,
  HookFormPFTextArea,
  HookFormPFTextInput,
} from "@app/components/HookFormPFFields";
import { NotificationsContext } from "@app/components/NotificationsContext";
import { useLinkComponent } from "@app/hooks/useLinkComponent";
import {
  useFetchAgents,
  useFetchModels,
  useStartAgentTestRunMutation,
} from "@app/queries/agentic";
import { useFetchApplications } from "@app/queries/applications";
import { useFetchIdentities } from "@app/queries/identities";
import { agenticAgentsWriteScopes } from "@app/scopes";
import { getAxiosErrorMessage, universalComparator } from "@app/utils/utils";

import { useModalLayerEscape } from "../../components/modal-layer-escape";
import {
  PICKER_MENU_HEIGHT,
  PICKER_MENU_POPPER,
  inOpenModal,
} from "../../components/picker-menu";
import { RunModelField } from "../../components/run-model-field";
import { useTargetBranchCheck } from "../../components/target-branch";
import { TargetBranchField } from "../../components/target-branch-field";

import { GoToModelsLink } from "./agent-form";
import {
  includedSkillReasons,
  useAddedSkillsOptions,
} from "./use-added-skills-options";

const MODAL_ID = "agent-test-modal";
const TITLE_ID = `${MODAL_ID}-title`;
const AGENT_HELPER_ID = "agent-test-agent-helper";
const APPLICATION_HELPER_ID = "agent-test-application-helper";
const ADDED_SKILLS_ID = "agent-test-added-skills";
const ADDED_SKILLS_HELPER_ID = `${ADDED_SKILLS_ID}-input-helper`;
const TARGET_BRANCH_ID = "agent-test-target-branch";

/** An agent, or a skill to try on an agent that the user picks. */
export type AgentTestTarget = { agent: Agent } | { skill: Skill };

interface AgentTestModalProps {
  /** Closed when null. */
  target: AgentTestTarget | null;
  onClose: () => void;
}

interface FormValues {
  agentId: string;
  applicationId: string;
  task: string;
  targetBranch: string;
  addedSkillIds: string[];
  /** The values of the agent's parameters, by name. */
  params: Record<string, string>;
}

const APPLICATION_BLOCK_REASONS: Record<ApplicationRunBlocker["kind"], string> =
  {
    noRepository: "agentic.execution.preflightReason.noRepository",
    unsupportedRepository:
      "agentic.execution.preflightReason.unsupportedRepository",
    noCredential: "agentic.execution.preflightReason.noCredential",
  };

/** A required checkbox starts as "false": left unticked, it is an answer. */
const defaultParams = (parameters: AgentParameter[] = []) =>
  Object.fromEntries(
    parameters.map(({ name, type, defaultValue, required }) => [
      name,
      defaultValue || (type === "boolean" && required ? "false" : ""),
    ])
  );

const targetKey = (target: AgentTestTarget) =>
  "agent" in target ? `agent-${target.agent.id}` : `skill-${target.skill.id}`;

/**
 * A component of its own: `useLinkComponent` needs the run's address, which is
 * known only after the start.
 */
const ToastLink: React.FC<{ to: string; children: React.ReactNode }> = ({
  to,
  children,
}) => {
  const link = useLinkComponent(to);
  return (
    <Button variant="link" isInline component={link}>
      {children}
    </Button>
  );
};

export const AgentTestModal: React.FC<AgentTestModalProps> = ({
  target,
  onClose,
}) => {
  const layerEscape = useModalLayerEscape({ onClose, modalId: MODAL_ID });
  // PatternFly fades a closed Modal out, which would show it empty.
  if (target == null) return null;

  return (
    <Modal
      {...layerEscape}
      focusTrapId={MODAL_ID}
      isOpen
      onClose={onClose}
      variant="medium"
      aria-labelledby={TITLE_ID}
    >
      <AgentTestModalContent
        key={targetKey(target)}
        target={target}
        onClose={onClose}
      />
    </Modal>
  );
};

const AgentTestModalContent: React.FC<{
  target: AgentTestTarget;
  onClose: () => void;
}> = ({ target, onClose }) => {
  const { t } = useTranslation();
  const { pushNotification } = React.useContext(NotificationsContext);
  const isMountedRef = React.useRef(false);
  React.useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);
  const targetSkill = "skill" in target ? target.skill : undefined;
  const isSkillMode = targetSkill != null;

  const hasAddedSkills = capabilities.agentTestRunAddedSkills;
  const isNoPush = capabilities.agentTestRunNoPush;

  const {
    data: applications,
    isLoading: isLoadingApplications,
    isSuccess: isApplicationsLoaded,
    error: applicationsError,
  } = useFetchApplications();
  const isApplicationsUnavailable =
    applicationsError != null && applications.length === 0;
  const hasNoApplications = isApplicationsLoaded && applications.length === 0;
  const {
    agents,
    isLoading: isLoadingAgents,
    fetchError: agentsError,
  } = useFetchAgents({ enabled: isSkillMode });
  const findAgent = (id?: string) =>
    "agent" in target
      ? target.agent
      : agents.find((candidate) => candidate.id === id);

  const schema = object({
    agentId: isSkillMode
      ? string().required(t("agentic.agent.testAgentRequired"))
      : string(),
    applicationId: string().required(
      t("agentic.agent.testApplicationRequired")
    ),
    task: string().trim().required(t("agentic.agent.testTaskRequired")),
    targetBranch: isNoPush
      ? string()
      : string().trim().required(t("agentic.execution.targetBranchRequired")),
    addedSkillIds: array(string().required()).required(),
    params: object().when("agentId", (id: string, params) =>
      params.shape(
        Object.fromEntries(
          (findAgent(id)?.parameters ?? []).map(({ name, required }) => [
            name,
            required
              ? string().trim().required(t("validation.required"))
              : string().trim(),
          ])
        )
      )
    ),
  });
  const {
    control,
    handleSubmit,
    setValue,
    formState: { isValid, isSubmitting },
  } = useForm<FormValues>({
    defaultValues: {
      agentId: "",
      applicationId: "",
      task: "",
      // A new name each time: the agent's commits are pushed to this branch.
      targetBranch: isNoPush ? "" : defaultTargetBranch(),
      addedSkillIds: targetSkill != null ? [targetSkill.id] : [],
      params: defaultParams(findAgent()?.parameters),
    },
    mode: "onChange",
    resolver: yupResolver(schema),
  });
  const agentId = useWatch({ control, name: "agentId" });
  const addedSkillIds = useWatch({ control, name: "addedSkillIds" });
  const applicationId = useWatch({ control, name: "applicationId" });
  const targetBranch = useWatch({ control, name: "targetBranch" });

  const agent = findAgent(agentId);
  const {
    models,
    isLoading: isLoadingModels,
    fetchError: modelsError,
  } = useFetchModels();
  const [chosenModel, setChosenModel] = React.useState<{
    agentId: string;
    modelId: string;
  }>();
  const runModels = agent != null ? getRunModels([agent], models) : undefined;
  const runModel = toRunModel(
    runModels,
    chosenModel?.agentId === agent?.id ? chosenModel?.modelId : undefined
  );
  const isModelMissing = runModels != null && runModel == null;
  const hasNoModel = runModels?.length === 0 && !isLoadingModels;
  // A run of an agent that is not Ready would wait without starting.
  const isNotReady = agent?.readiness?.ready === false;
  const canManageAgents = useHasSomeScopes(agenticAgentsWriteScopes);
  const canViewModels = useHasSomeScopes(adminViewScopes);
  const hasUsableModel = models.some(isUsableModel);
  const noModelHelp =
    modelsError != null && models.length === 0 ? (
      t("agentic.agent.modelsUnavailable")
    ) : hasUsableModel && canManageAgents && !agent?.operatorManaged ? (
      t("agentic.agent.testNoModelHelp")
    ) : !hasUsableModel && canViewModels ? (
      <>
        {t("agentic.agent.noUsableModels")} <GoToModelsLink />
      </>
    ) : (
      t("agentic.agent.testNoModelHelpAdmin")
    );
  const {
    options: skillOptions,
    isSelectable,
    knownCollections,
    isLoading: isSkillsLoading,
    isUnavailable: isSkillsUnavailable,
    hasNoSkills,
  } = useAddedSkillsOptions(agent, targetSkill, { enabled: hasAddedSkills });
  const isAddedSkillsDisabled =
    isSkillsLoading || isSkillsUnavailable || hasNoSkills;
  // A skill the chosen agent already has stays in the form, unselected, and
  // comes back when the user picks an agent that lacks it.
  const selectedSkillIds = addedSkillIds.filter(isSelectable);

  const agentOptions = React.useMemo<FilterSelectOptionProps[]>(
    () =>
      targetSkill == null
        ? []
        : [...agents]
            .sort((a, b) => universalComparator(a.name, b.name))
            .map((candidate) => ({
              value: candidate.id,
              label: candidate.name,
              optionProps: includedSkillReasons(
                candidate,
                knownCollections,
                t
              ).has(targetSkill.id)
                ? {
                    description: t("agentic.agent.testAgentHasSkill", {
                      skill: targetSkill.name,
                    }),
                  }
                : undefined,
            })),
    [agents, knownCollections, targetSkill, t]
  );

  const selectedApplication = applications.find(
    (application) => String(application.id) === applicationId
  );
  const branchCheck = useTargetBranchCheck(
    targetBranch,
    selectedApplication != null && !isNoPush ? [selectedApplication] : []
  );
  const branchError = isNoPush ? undefined : branchCheck.error;
  // A test run clones and pushes as a plan run does, so it needs the same.
  // When the credentials cannot be read, a missing one is not reported.
  const {
    identities,
    isSuccess: hasIdentities,
    isFetching: isLoadingIdentities,
  } = useFetchIdentities();
  const runBlocker =
    selectedApplication != null
      ? applicationRunBlocker(
          selectedApplication,
          hasIdentities ? identities : undefined
        )
      : undefined;
  // Without a push, the harness clones with a credential when it has one.
  const applicationBlocker =
    isNoPush && runBlocker?.kind === "noCredential" ? undefined : runBlocker;
  const applicationBlockReason =
    applicationBlocker != null
      ? t(APPLICATION_BLOCK_REASONS[applicationBlocker.kind])
      : undefined;

  const applicationOptions: FilterSelectOptionProps[] = applications.map(
    (application) => ({
      value: application.id.toString(),
      label: application.name,
    })
  );

  const startRun = useStartAgentTestRunMutation(
    (run) => {
      pushNotification({
        title: t("agentic.agent.testRunQueued", { name: run.id }),
        message: (
          <ToastLink
            to={generatePath(DevPaths.agentTestRunDetails, {
              agentId: run.agent.id,
              runId: run.id,
            })}
          >
            {t("agentic.agent.viewTestRun")}
          </ToastLink>
        ),
        variant: "success",
      });
      // Cancelled while it started: another dialog may be open now.
      if (isMountedRef.current) onClose();
    },
    (error: AxiosError) => {
      pushNotification({
        title: getAxiosErrorMessage(error),
        variant: "danger",
      });
    }
  );

  const submit = (values: FormValues) => {
    if (agent == null || isModelMissing || isNotReady || branchError != null) {
      return;
    }
    const added = hasAddedSkills
      ? values.addedSkillIds.filter(isSelectable)
      : [];
    startRun.mutate({
      agentId: agent.id,
      modelId: runModel?.id ?? agent.model.id,
      applicationId: Number(values.applicationId),
      task: values.task.trim(),
      ...(!isNoPush && { targetBranch: values.targetBranch.trim() }),
      params: values.params,
      ...(added.length > 0 && { addedSkills: added.map((id) => ({ id })) }),
    });
  };

  const addedSkillsHelper = isSkillsUnavailable ? (
    <HelperTextItem variant="warning">
      {targetSkill != null && isSelectable(targetSkill.id)
        ? t("agentic.agent.testAddedSkillsUnavailableSkill")
        : t("agentic.agent.testAddedSkillsUnavailable")}
    </HelperTextItem>
  ) : (
    <HelperTextItem>{t("agentic.agent.testAddedSkillsHelp")}</HelperTextItem>
  );

  return (
    <>
      <ModalHeader
        labelId={TITLE_ID}
        title={
          isSkillMode
            ? t("agentic.agent.test")
            : t("agentic.agent.testTitle", { agent: agent?.name })
        }
      />
      <ModalBody>
        <Form id="agent-test-form" onSubmit={handleSubmit(submit)}>
          {isSkillMode && (
            <HookFormPFGroupController
              control={control}
              name="agentId"
              label={t("terms.agent")}
              fieldId="agent-test-agent-select-input"
              isRequired
              renderInput={({ field: { value, onChange } }) => (
                <>
                  <TypeaheadSelect
                    toggleId="agent-test-agent-select"
                    toggleAriaLabel={t("agentic.agent.testAgentSelect")}
                    ariaLabel={t("terms.agent")}
                    inputAriaLabel={t("terms.agent")}
                    value={value}
                    options={agentOptions}
                    isDisabled={isLoadingAgents || agentsError != null}
                    maxMenuHeight={PICKER_MENU_HEIGHT}
                    popperProps={PICKER_MENU_POPPER}
                    inputAriaDescribedBy={
                      agentsError != null ? AGENT_HELPER_ID : undefined
                    }
                    onSelect={(selection) => {
                      setValue(
                        "params",
                        defaultParams(findAgent(selection)?.parameters)
                      );
                      onChange(selection ?? "");
                    }}
                    placeholderText={t("agentic.agent.testAgentPlaceholder")}
                  />
                  {agentsError != null && (
                    <FormHelperText id={AGENT_HELPER_ID}>
                      <HelperText>
                        <HelperTextItem variant="error">
                          {t("agentic.agent.testAgentsUnavailable")}
                        </HelperTextItem>
                      </HelperText>
                    </FormHelperText>
                  )}
                </>
              )}
            />
          )}
          {agent != null && hasNoModel && (
            <Alert
              isInline
              variant="warning"
              component="h2"
              title={
                agentHasNoModel(agent)
                  ? t("agentic.agent.testNoModel", { agent: agent.name })
                  : t("agentic.agent.testNoUsableModel", { agent: agent.name })
              }
            >
              {noModelHelp}
            </Alert>
          )}
          {agent != null && runModels != null && runModels.length > 0 && (
            <RunModelField
              id="agent-test-model"
              options={runModels}
              value={runModel}
              onSelect={(modelId) =>
                setChosenModel({ agentId: agent.id, modelId })
              }
              isFullWidth
              maxMenuHeight={PICKER_MENU_HEIGHT}
              menuAppendTo={inOpenModal}
            />
          )}
          {!hasNoModel && isNotReady && (
            <Alert
              isInline
              variant="warning"
              component="h2"
              title={t("agentic.agent.testNotReady", { agent: agent.name })}
            >
              {agent.readiness?.message}
            </Alert>
          )}
          <HookFormPFGroupController
            control={control}
            name="applicationId"
            label={t("terms.application")}
            fieldId="agent-test-application-select-input"
            isRequired
            renderInput={({ field: { value, onChange } }) => (
              <>
                <TypeaheadSelect
                  toggleId="agent-test-application-select"
                  popperProps={{ appendTo: inOpenModal }}
                  toggleAriaLabel={t("agentic.agent.testApplicationSelect")}
                  ariaLabel={t("terms.application")}
                  inputAriaLabel={t("terms.application")}
                  value={value}
                  options={applicationOptions}
                  isDisabled={
                    isLoadingApplications ||
                    isApplicationsUnavailable ||
                    hasNoApplications
                  }
                  inputAriaDescribedBy={
                    isApplicationsUnavailable || applicationBlockReason != null
                      ? APPLICATION_HELPER_ID
                      : undefined
                  }
                  onSelect={(selection) => onChange(selection ?? "")}
                  placeholderText={
                    hasNoApplications
                      ? t("agentic.agent.testNoApplications")
                      : t("agentic.agent.testApplicationPlaceholder")
                  }
                />
                {isApplicationsUnavailable ? (
                  <FormHelperText id={APPLICATION_HELPER_ID}>
                    <HelperText>
                      <HelperTextItem variant="error">
                        {t("agentic.agent.testApplicationsUnavailable")}
                      </HelperTextItem>
                    </HelperText>
                  </FormHelperText>
                ) : applicationBlockReason != null ? (
                  <FormHelperText id={APPLICATION_HELPER_ID}>
                    <HelperText>
                      <HelperTextItem variant="error">
                        {applicationBlockReason}
                      </HelperTextItem>
                    </HelperText>
                  </FormHelperText>
                ) : null}
              </>
            )}
          />
          <HookFormPFTextArea
            control={control}
            name="task"
            label={t("agentic.agent.testTask")}
            fieldId="agent-test-task"
            helperText={t("agentic.agent.testTaskHelp")}
            rows={4}
            resizeOrientation="vertical"
            isRequired
          />
          {!isNoPush && (
            <TargetBranchField
              control={control}
              name="targetBranch"
              fieldId={TARGET_BRANCH_ID}
              check={branchCheck}
            />
          )}
          {hasAddedSkills && (
            <HookFormPFGroupController
              control={control}
              name="addedSkillIds"
              label={t("agentic.agent.testAddedSkills")}
              fieldId={`${ADDED_SKILLS_ID}-input`}
              renderInput={() => (
                <>
                  <MultiSelect
                    toggleId={ADDED_SKILLS_ID}
                    toggleAriaLabel={t("agentic.agent.selectSkills")}
                    ariaLabel={t("agentic.agent.testAddedSkills")}
                    placeholderText={
                      hasNoSkills
                        ? t("agentic.skill.emptyTitle")
                        : t("agentic.agent.selectSkills")
                    }
                    options={skillOptions}
                    values={selectedSkillIds}
                    isDisabled={isAddedSkillsDisabled}
                    hasCheckbox
                    hasBadge
                    hasChips
                    maxMenuHeight={PICKER_MENU_HEIGHT}
                    popperProps={PICKER_MENU_POPPER}
                    inputAriaLabel={t("agentic.agent.testAddedSkills")}
                    inputAriaDescribedBy={ADDED_SKILLS_HELPER_ID}
                    onSelect={(selection) => {
                      if (
                        selection == null ||
                        isAddedSkillsDisabled ||
                        !isSelectable(selection)
                      ) {
                        return;
                      }
                      setValue(
                        "addedSkillIds",
                        addedSkillIds.includes(selection)
                          ? addedSkillIds.filter((id) => id !== selection)
                          : [...addedSkillIds, selection],
                        { shouldDirty: true, shouldValidate: true }
                      );
                    }}
                    onClear={() => {
                      if (isAddedSkillsDisabled) return;
                      setValue("addedSkillIds", [], {
                        shouldDirty: true,
                        shouldValidate: true,
                      });
                    }}
                  />
                  <FormHelperText id={ADDED_SKILLS_HELPER_ID}>
                    <HelperText>{addedSkillsHelper}</HelperText>
                  </FormHelperText>
                </>
              )}
            />
          )}
          {agent != null && agent.parameters.length > 0 && (
            <FormSection
              title={t("agentic.agent.parameters")}
              titleElement="h2"
            >
              {agent.parameters.map(({ name, type, description, required }) =>
                type === "boolean" ? (
                  <HookFormPFGroupController
                    key={name}
                    control={control}
                    name={`params.${name}`}
                    fieldId={`agent-test-parameter-${name}`}
                    renderInput={({ field: { value, onChange } }) => (
                      <Checkbox
                        id={`agent-test-parameter-${name}`}
                        label={name}
                        description={description}
                        // A default can be any boolean the controller parses.
                        isChecked={/^(1|t|true)$/i.test(value)}
                        onChange={(_event, checked) =>
                          onChange(String(checked))
                        }
                      />
                    )}
                  />
                ) : (
                  <HookFormPFTextInput
                    key={name}
                    control={control}
                    name={`params.${name}`}
                    label={name}
                    fieldId={`agent-test-parameter-${name}`}
                    helperText={description}
                    isRequired={required}
                    type={type === "number" ? "number" : "text"}
                  />
                )
              )}
            </FormSection>
          )}
        </Form>
      </ModalBody>
      <ModalFooter>
        <Button
          type="submit"
          form="agent-test-form"
          variant="primary"
          isDisabled={
            agent == null ||
            isModelMissing ||
            isNotReady ||
            (isLoadingIdentities && !isNoPush) ||
            applicationBlocker != null ||
            !isValid ||
            branchError != null ||
            branchCheck.isPending ||
            isSubmitting ||
            startRun.isPending
          }
          isLoading={startRun.isPending}
        >
          {t("agentic.agent.startTest")}
        </Button>
        <Button variant="link" onClick={onClose}>
          {t("actions.cancel")}
        </Button>
      </ModalFooter>
    </>
  );
};
